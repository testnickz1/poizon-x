import Link from 'next/link';
import { requireStaff } from '@/lib/auth';
import { db } from '@/lib/db';
import { SHIPMENT_STATUS, dateRu, kg, money } from '@/lib/format';
import { clientCode } from '@/lib/config';
import { Badge, Tabs } from '@/components/ui';

export default async function AdminShipments({ searchParams }: { searchParams: { status?: string } }) {
  await requireStaff();
  // По умолчанию — все отправления, новые сверху: свежая заявка клиента видна сразу, без выбора вкладки.
  const status = searchParams.status && (searchParams.status === 'all' || SHIPMENT_STATUS[searchParams.status]) ? searchParams.status : 'all';
  let query = db()
    .from('shipments')
    .select('id,no,status,method,weight_kg,cost_rub,track,created_at,users!inner(client_no,name)')
    .order('created_at', { ascending: false })
    .limit(200);
  if (status !== 'all') query = query.eq('status', status);
  const [{ data }, { data: allStatuses }] = await Promise.all([query, db().from('shipments').select('status')]);
  const counts: Record<string, number> = {};
  for (const r of allStatuses ?? []) counts[r.status] = (counts[r.status] ?? 0) + 1;
  const total = (allStatuses ?? []).length;
  const rows = (data ?? []) as unknown as {
    id: string; no: number; status: string; method: string | null; weight_kg: number | null; cost_rub: number | null; track: string | null; created_at: string;
    users: { client_no: number; name: string };
  }[];

  return (
    <div className="stack">
      <Tabs
        items={[
          { href: '/admin/shipments?status=all', label: `Все · ${total}`, active: status === 'all' },
          ...Object.entries(SHIPMENT_STATUS).map(([k, v]) => ({
            href: `/admin/shipments?status=${k}`,
            label: counts[k] ? `${v.label} · ${counts[k]}` : v.label,
            active: k === status,
          })),
        ]}
      />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>№</th><th>Клиент</th><th>Способ</th><th>Вес</th><th>Стоимость</th><th>Трек</th><th>Статус</th><th>Дата</th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id}>
                <td><Link href={`/admin/shipments/${s.id}`} style={{ color: 'var(--accent)' }}>#{s.no}</Link></td>
                <td>{clientCode(s.users.client_no)}<div className="xs muted">{s.users.name}</div></td>
                <td>{s.method || '—'}</td>
                <td>{s.weight_kg != null ? kg(s.weight_kg) : '—'}</td>
                <td>{s.cost_rub != null ? money(s.cost_rub) : '—'}</td>
                <td>{s.track || '—'}</td>
                <td><Badge tone={SHIPMENT_STATUS[s.status].tone}>{SHIPMENT_STATUS[s.status].label}</Badge></td>
                <td>{dateRu(s.created_at)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="muted">{status === 'all' ? 'Отправлений пока нет' : 'Отправлений в этом статусе нет'}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}