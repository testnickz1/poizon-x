import Link from 'next/link';
import { Truck } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { SHIPMENT_STATUS, ACTIVE_SHIPMENT_STATUSES, dateRu, kg, money } from '@/lib/format';
import { Badge, Empty, Sections, Tabs, Title } from '@/components/ui';

export default async function ShipmentsPage({ searchParams }: { searchParams: { tab?: string } }) {
  const u = await requireUser();
  const tab = searchParams.tab === 'done' ? 'done' : 'active';
  const { data } = await db()
    .from('shipments')
    .select('id,no,status,method,weight_kg,cost_rub,track,created_at')
    .eq('user_id', u.id)
    .in('status', tab === 'active' ? ACTIVE_SHIPMENT_STATUSES : ['delivered', 'cancelled'])
    .order('created_at', { ascending: false });

  return (
    <>
      <Sections active="shipments" />
      <Title action={<Link href="/shipments/new" className="btn primary sm">+ Отправить</Link>}>Отправления</Title>
      <Tabs
        items={[
          { href: '/shipments?tab=active', label: 'Активные', active: tab === 'active' },
          { href: '/shipments?tab=done', label: 'Завершённые', active: tab === 'done' },
        ]}
      />
      {(data ?? []).length === 0 ? (
        <Empty icon={<Truck />} title="Отправлений пока нет" text="Когда товары придут на склад, отметьте их и создайте отправление" href="/warehouse" action="Перейти на склад" />
      ) : (
        <div className="list">
          {(data ?? []).map((s) => {
            const st = SHIPMENT_STATUS[s.status];
            return (
              <Link key={s.id} href={`/shipments/${s.id}`} className="card link">
                <div className="row between">
                  <b>Отправление #{s.no}</b>
                  <Badge tone={st.tone}>{st.label}</Badge>
                </div>
                <div className="small muted">
                  {s.method ? `${s.method} · ` : ''}
                  {dateRu(s.created_at)}
                  {s.weight_kg != null ? ` · ${kg(s.weight_kg)}` : ''}
                </div>
                <div className="row between small" style={{ marginTop: 4 }}>
                  <span className="muted">{s.track ? `Трек: ${s.track}` : ''}</span>
                  {s.cost_rub != null && <b>{money(s.cost_rub)}</b>}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}