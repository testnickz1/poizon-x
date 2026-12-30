import Link from 'next/link';
import { requireStaff } from '@/lib/auth';
import { db } from '@/lib/db';
import { ORDER_STATUS, dateRu, money } from '@/lib/format';
import { clientCode } from '@/lib/config';
import { Badge } from '@/components/ui';

export default async function AdminOrders({ searchParams }: { searchParams: { status?: string; q?: string } }) {
  await requireStaff();
  const status = searchParams.status && ORDER_STATUS[searchParams.status] ? searchParams.status : '';
  const q = (searchParams.q ?? '').replace(/\D/g, '');

  let query = db().from('orders').select('id,no,title,url,status,total_rub,created_at,requested:px_request->>planCode,quoted:px_quote->>code,users!inner(client_no,name)').order('created_at', { ascending: false }).limit(200);
  if (status) query = query.eq('status', status);
  if (q) query = query.eq('no', Number(q));
  const { data } = await query;
  const rows = (data ?? []) as unknown as {
    id: string; no: number; title: string | null; url: string; status: string; total_rub: number | null; created_at: string;
    requested: string | null; quoted: string | null;
    users: { client_no: number; name: string };
  }[];

  const planOf = (o: typeof rows[number]) => o.quoted ?? o.requested;
  const priority = (o: typeof rows[number]) =>
    ['new','paid'].includes(o.status) ? (planOf(o) === 'BLACK' ? 2 : planOf(o) === 'PLUS' ? 1 : 0) : 0;
  rows.sort((a,b) => priority(b) - priority(a));

  return (
    <div className="stack">
      <form className="inline-form" method="get">
        <label className="field">
          <span>Статус</span>
          <select name="status" defaultValue={status}>
            <option value="">Все</option>
            {Object.entries(ORDER_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <label className="field"><span>Номер заказа</span><input type="search" name="q" defaultValue={searchParams.q ?? ''} placeholder="1001" /></label>
        <button className="btn primary">Найти</button>
      </form>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>№</th><th>Клиент</th><th>Товар</th><th>Сумма</th><th>Статус</th><th>Дата</th></tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id}>
                <td><Link href={`/admin/orders/${o.id}`} style={{ color: 'var(--accent)' }}>#{o.no}</Link></td>
                <td>{clientCode(o.users.client_no)}<div className="xs muted">{o.users.name}</div>
                  {planOf(o) && planOf(o) !== 'Обычный' && <b className="xs" style={{color:'var(--accent)'}}>X {planOf(o)}</b>}
                </td>
                <td style={{ maxWidth: 280 }} className="ellipsis">{o.title || o.url}</td>
                <td>{o.total_rub != null ? money(o.total_rub) : '—'}</td>
                <td><Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge></td>
                <td>{dateRu(o.created_at)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="muted">Ничего не найдено</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}