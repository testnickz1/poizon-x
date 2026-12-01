import Link from 'next/link';
import { requireStaff } from '@/lib/auth';
import { db } from '@/lib/db';

async function count(table: string, status: string) {
  const { count } = await db().from(table).select('id', { count: 'exact', head: true }).eq('status', status);
  return count ?? 0;
}

export default async function AdminHome() {
  await requireStaff();
  const [newOrders, paidOrders, incoming, requested, paidShipments, topups] = await Promise.all([
    count('orders', 'new'),
    count('orders', 'paid'),
    count('parcels', 'incoming'),
    count('shipments', 'requested'),
    count('shipments', 'paid'),
    count('topups', 'pending'),
  ]);
  const cards = [
    { href: '/admin/orders?status=new', n: newOrders, label: 'Заказы на расчёт' },
    { href: '/admin/orders?status=paid', n: paidOrders, label: 'Оплачены — выкупить' },
    { href: '/admin/parcels?tab=incoming', n: incoming, label: 'Посылки едут на склад' },
    { href: '/admin/shipments?status=requested', n: requested, label: 'Отправления на расчёт' },
    { href: '/admin/shipments?status=paid', n: paidShipments, label: 'Оплачены — упаковать' },
    { href: '/admin/topups', n: topups, label: 'Пополнения ждут проверки' },
  ];
  return (
    <div className="grid-cards">
      {cards.map((c) => (
        <Link key={c.label} href={c.href} className="card link stat">
          <div className="n" style={{ color: c.n > 0 ? 'var(--accent)' : undefined }}>{c.n}</div>
          <div className="small muted">{c.label}</div>
        </Link>
      ))}
    </div>
  );
}