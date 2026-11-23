import Link from 'next/link';
import { ShoppingBag } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { ORDER_STATUS, PLATFORMS, ACTIVE_ORDER_STATUSES, dateRu, money } from '@/lib/format';
import { Badge, Empty, Sections, Tabs, Title } from '@/components/ui';

const TABS: Record<string, { label: string; statuses: string[] }> = {
  active: { label: 'Активные', statuses: ACTIVE_ORDER_STATUSES },
  done: { label: 'Выполненные', statuses: ['at_warehouse'] },
  cancelled: { label: 'Отменённые', statuses: ['cancelled'] },
};

export default async function OrdersPage({ searchParams }: { searchParams: { tab?: string } }) {
  const u = await requireUser();
  const tab = searchParams.tab && TABS[searchParams.tab] ? searchParams.tab : 'active';
  const { data } = await db()
    .from('orders')
    .select('id,no,title,url,platform,qty,status,total_rub,created_at')
    .eq('user_id', u.id)
    .in('status', TABS[tab].statuses)
    .order('created_at', { ascending: false });

  return (
    <>
      <Sections active="orders" />
      <Title action={<Link href="/orders/new" className="btn primary sm">+ Новый заказ</Link>}>Мои заказы</Title>
      <Tabs items={Object.entries(TABS).map(([k, t]) => ({ href: `/orders?tab=${k}`, label: t.label, active: k === tab }))} />
      {(data ?? []).length === 0 ? (
        tab === 'active' ? (
          <Empty icon={<ShoppingBag />} title="Активных заказов нет" text="Вставьте ссылку на товар — мы выкупим его и пришлём фото со склада" href="/orders/new" action="Выкуп по ссылке" />
        ) : (
          <Empty icon={<ShoppingBag />} title="Здесь пусто" text="Заказы в этом разделе появятся автоматически" />
        )
      ) : (
        <div className="list">
          {(data ?? []).map((o) => {
            const st = ORDER_STATUS[o.status];
            return (
              <Link key={o.id} href={`/orders/${o.id}`} className="card link">
                <div className="row between">
                  <b>Заказ #{o.no}</b>
                  <Badge tone={st.tone}>{st.label}</Badge>
                </div>
                <div className="ellipsis" style={{ margin: '4px 0' }}>{o.title || o.url}</div>
                <div className="row between small muted">
                  <span>
                    {PLATFORMS[o.platform] ?? o.platform} · {o.qty} шт. · {dateRu(o.created_at)}
                  </span>
                  {o.total_rub != null && <b style={{ color: 'var(--text)' }}>{money(o.total_rub)}</b>}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}