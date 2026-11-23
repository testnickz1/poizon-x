import Link from 'next/link';
import { Package, Truck } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { PARCEL_STATUS, dateRu, kg } from '@/lib/format';
import { Badge, Empty, Photos, Sections, Tabs, Title } from '@/components/ui';

export default async function WarehousePage({ searchParams }: { searchParams: { tab?: string } }) {
  const u = await requireUser();
  const tab = searchParams.tab === 'incoming' ? 'incoming' : 'stock';

  const { data } = await db()
    .from('parcels')
    .select('*')
    .eq('user_id', u.id)
    .in('status', ['incoming', 'in_stock'])
    .order('created_at', { ascending: false });
  const all = data ?? [];
  const stock = all.filter((p) => p.status === 'in_stock');
  const incoming = all.filter((p) => p.status === 'incoming');
  const list = tab === 'stock' ? stock : incoming;

  return (
    <>
      <Sections active="warehouse" />
      <Title action={<Link href="/warehouse/new" className="btn primary sm">+ Самовыкуп</Link>}>Склад</Title>
      <Tabs
        items={[
          { href: '/warehouse?tab=stock', label: `На складе · ${stock.length}`, active: tab === 'stock' },
          { href: '/warehouse?tab=incoming', label: `Едут на склад · ${incoming.length}`, active: tab === 'incoming' },
        ]}
      />
      {list.length === 0 ? (
        tab === 'stock' ? (
          <Empty icon={<Package />} title="На складе пока пусто" text="Товары появятся здесь, как только придут на склад в Китае" href="/more/warehouse-address" action="Адрес склада" />
        ) : (
          <Empty icon={<Truck />} title="Ничего не едет" text="Купили сами на адрес склада? Добавьте трек-номер" href="/warehouse/new" action="Добавить трек" />
        )
      ) : (
        <div className="list">
          {list.map((p) => (
            <div key={p.id} className="card">
              <div className="row between">
                <b>{p.title || 'Посылка'}</b>
                {p.weight_kg != null ? <Badge tone="ok">{kg(p.weight_kg)}</Badge> : <Badge tone={PARCEL_STATUS[p.status].tone}>{PARCEL_STATUS[p.status].label}</Badge>}
              </div>
              <div className="small muted">
                #{p.no}
                {p.track ? ` · ${p.track}` : ''}
                {p.arrived_at ? ` · принята ${dateRu(p.arrived_at)}` : ''}
              </div>
              <Photos urls={p.photo_urls} />
            </div>
          ))}
        </div>
      )}
      {tab === 'stock' && stock.length > 0 && (
        <Link href="/shipments/new" className="btn primary block mt">Создать отправление</Link>
      )}
    </>
  );
}