import Link from 'next/link';
import { requireStaff } from '@/lib/auth';
import { db } from '@/lib/db';
import { BRAND } from '@/lib/config';
import { ROLE_LABEL } from '@/lib/format';
import AdminNav from './AdminNav';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const u = await requireStaff();
  // Что ждёт действия менеджера (подсветка в меню): расчёт и выкуп, приёмка, расчёт и упаковка, проверка пополнений.
  const count = async (table: string, statuses: string[]) => {
    const { count: c } = await db().from(table).select('id', { count: 'exact', head: true }).in('status', statuses);
    return c ?? 0;
  };
  const [ordersTodo, parcelsTodo, shipmentsTodo, topupsTodo] = await Promise.all([
    count('orders', ['new', 'paid']),
    count('parcels', ['incoming']),
    count('shipments', ['requested', 'paid']),
    count('topups', ['pending']),
  ]);
  const items = [
    { href: '/admin', label: 'Сводка' },
    { href: '/admin/orders', label: 'Заказы', badge: ordersTodo },
    { href: '/admin/parcels', label: 'Склад', badge: parcelsTodo },
    { href: '/admin/shipments', label: 'Отправления', badge: shipmentsTodo },
    { href: '/admin/topups', label: 'Пополнения', badge: topupsTodo },
    { href: '/admin/catalog', label: 'Модели' },
    { href: '/admin/users', label: 'Клиенты' },
    ...(u.role === 'admin'
      ? [
          { href: '/admin/pricing', label: 'Цены и услуги' },
          { href: '/admin/cases', label: 'Кейсы' },
          { href: '/admin/settings', label: 'Настройки' },
        ]
      : []),
  ];
  return (
    <div className="admin">
      <div className="admin-head">
        <h1>{BRAND} · админка</h1>
        <div className="small muted">
          {u.name} · {ROLE_LABEL[u.role]} ·{' '}
          <Link href="/home" style={{ color: 'var(--accent)' }}>
            в приложение
          </Link>
        </div>
      </div>
      <AdminNav items={items} />
      {children}
    </div>
  );
}
