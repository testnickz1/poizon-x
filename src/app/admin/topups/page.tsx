import Link from 'next/link';
import { requireStaff } from '@/lib/auth';
import { db } from '@/lib/db';
import { TOPUP_STATUS, dateTimeRu, money } from '@/lib/format';
import { clientCode } from '@/lib/config';
import { processTopup } from '../actions';
import Submit from '@/components/Submit';
import { Badge, Flash, Tabs } from '@/components/ui';

export default async function AdminTopups({ searchParams }: { searchParams: { tab?: string; error?: string; ok?: string } }) {
  await requireStaff();
  const tab = searchParams.tab === 'all' ? 'all' : 'pending';
  let q = db().from('topups').select('*,users!topups_user_id_fkey!inner(id,client_no,name)').order('created_at', { ascending: false }).limit(200);
  if (tab === 'pending') q = q.eq('status', 'pending');
  const { data } = await q;
  const rows = (data ?? []) as unknown as {
    id: string; amount: number; method: string | null; comment: string | null; status: string; created_at: string;
    users: { id: string; client_no: number; name: string };
  }[];

  return (
    <div className="stack">
      <Flash error={searchParams.error} success={searchParams.ok} />
      <Tabs items={[
        { href: '/admin/topups?tab=pending', label: 'Ожидают', active: tab === 'pending' },
        { href: '/admin/topups?tab=all', label: 'Все', active: tab === 'all' },
      ]} />
      <div className="list">
        {rows.length === 0 && <div className="card muted">Заявок нет</div>}
        {rows.map((t) => (
          <div key={t.id} className="card">
            <div className="row between wrap">
              <div>
                <Link href={`/admin/users/${t.users.id}`} style={{ color: 'var(--accent)' }}>{clientCode(t.users.client_no)}</Link> · {t.users.name}
                <div className="small muted">{t.method} · {dateTimeRu(t.created_at)}{t.comment ? ` · ${t.comment}` : ''}</div>
              </div>
              <div className="row">
                <b>{money(t.amount)}</b>
                <Badge tone={TOPUP_STATUS[t.status].tone}>{TOPUP_STATUS[t.status].label}</Badge>
              </div>
            </div>
            {t.status === 'pending' && (
              <form action={processTopup} className="inline-form mt">
                <input type="hidden" name="id" value={t.id} />
                <label className="field"><span>Фактически поступило, ₽</span><input type="number" step="0.01" min="0" name="fact" defaultValue={t.amount} /></label>
                <button name="decision" value="confirm" className="btn primary">Зачислить</button>
                <button name="decision" value="reject" className="btn danger">Отклонить</button>
              </form>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}