import PlanHistory from '@/components/PlanHistory';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db, User } from '@/lib/db';
import { getUser, requireStaff } from '@/lib/auth';
import { clientCode } from '@/lib/config';
import { ORDER_STATUS, SHIPMENT_STATUS, ROLE_LABEL, TX_KIND, dateRu, dateTimeRu, kg, money } from '@/lib/format';
import { tierOf, loadTiers } from '@/lib/loyalty';
import { adjustBalance, setRole } from '../../actions';
import Submit from '@/components/Submit';
import { Badge, Flash, KV, Title } from '@/components/ui';

export default async function AdminUser({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { error?: string; ok?: string };
}) {
  await requireStaff();
  const me = await getUser();
  const { data } = await db().from('users').select('*').eq('id', params.id).maybeSingle();
  if (!data) notFound();
  const u = data as User;
  const [{ data: inviter }, { data: orders }, { data: shipments }, { data: txs }] = await Promise.all([
    u.referred_by
      ? db().from('users').select('id,client_no,name').eq('id', u.referred_by).maybeSingle()
      : Promise.resolve({ data: null }),
    db()
      .from('orders')
      .select('id,no,title,url,status,total_rub')
      .eq('user_id', u.id)
      .order('created_at', { ascending: false })
      .limit(10),
    db().from('shipments').select('id,no,status,cost_rub').eq('user_id', u.id).order('created_at', { ascending: false }).limit(10),
    db().from('transactions').select('*').eq('user_id', u.id).order('created_at', { ascending: false }).limit(15),
  ]);

  return (
    <div className="stack">
      <PlanHistory user={u.id} />
      <Title>
        {clientCode(u.client_no)} · {u.name}
      </Title>
      <Flash error={searchParams.error} success={searchParams.ok} />

      <div className="grid-2">
        <div className="card">
          <KV k="Почта">{u.email || '—'}</KV>
          <KV k="Telegram">{u.telegram_username ? `@${u.telegram_username}` : u.telegram_id ? 'привязан' : '—'}</KV>
          <KV k="Роль">{ROLE_LABEL[u.role]}</KV>
          <KV k="Баланс">
            <b>{money(u.balance)}</b>
          </KV>
          <KV k="Выкуплено товаров">
            {money(u.spent_rub)} · {tierOf(u.spent_rub, await loadTiers()).tier.name}
          </KV>
          <KV k="Отправлено (вес)">{kg(u.shipped_kg)}</KV>
          <KV k="Регистрация">{dateRu(u.created_at)}</KV>
          <KV k="Пригласил">
            {inviter ? (
              <Link href={`/admin/users/${inviter.id}`} style={{ color: 'var(--accent)' }}>
                {clientCode(inviter.client_no)} · {inviter.name}
              </Link>
            ) : (
              '—'
            )}
          </KV>
        </div>

        <div className="stack">
          {me?.role === 'admin' ? (
            <form action={adjustBalance} className="card stack">
              <h3>Изменить баланс</h3>
              <input type="hidden" name="id" value={u.id} />
              <div className="inline-form">
                <label className="field">
                  <span>Сумма (+ / −)</span>
                  <input type="number" step="0.01" name="amount" required />
                </label>
                <label className="field">
                  <span>Основание</span>
                  <input type="text" name="note" required />
                </label>
              </div>
              <Submit confirm="Изменить баланс клиента?">Применить</Submit>
            </form>
          ) : (
            <div className="card small muted">Баланс вручную меняет только админ.</div>
          )}

          {me?.role === 'admin' && (
            <form action={setRole} className="card inline-form">
              <input type="hidden" name="id" value={u.id} />
              <label className="field">
                <span>Роль</span>
                <select name="role" defaultValue={u.role}>
                  {Object.entries(ROLE_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <Submit className="btn primary">Сменить</Submit>
            </form>
          )}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3>Заказы</h3>
          {(orders ?? []).map((o) => (
            <div key={o.id} className="row between" style={{ padding: '6px 0' }}>
              <Link href={`/admin/orders/${o.id}`} style={{ color: 'var(--accent)' }}>
                #{o.no}
              </Link>
              <span className="grow ellipsis small muted">{o.title || o.url}</span>
              <Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge>
            </div>
          ))}
          {(orders ?? []).length === 0 && <p className="small muted mt">Нет заказов</p>}
        </div>
        <div className="card">
          <h3>Отправления</h3>
          {(shipments ?? []).map((s) => (
            <div key={s.id} className="row between" style={{ padding: '6px 0' }}>
              <Link href={`/admin/shipments/${s.id}`} style={{ color: 'var(--accent)' }}>
                #{s.no}
              </Link>
              <span className="small muted">{s.cost_rub != null ? money(s.cost_rub) : ''}</span>
              <Badge tone={SHIPMENT_STATUS[s.status].tone}>{SHIPMENT_STATUS[s.status].label}</Badge>
            </div>
          ))}
          {(shipments ?? []).length === 0 && <p className="small muted mt">Нет отправлений</p>}
        </div>
      </div>

      <div className="card">
        <h3>Последние операции</h3>
        {(txs ?? []).map((t) => (
          <div key={t.id} className="row between" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
            <div>
              <div>{TX_KIND[t.kind] ?? t.kind}</div>
              <div className="xs muted">
                {t.note ? `${t.note} · ` : ''}
                {dateTimeRu(t.created_at)}
              </div>
            </div>
            <span className={Number(t.amount) > 0 ? 'plus' : 'minus'}>
              {Number(t.amount) > 0 ? '+' : '−'}
              {money(Math.abs(Number(t.amount)))}
            </span>
          </div>
        ))}
        {(txs ?? []).length === 0 && <p className="small muted mt">Операций нет</p>}
      </div>
    </div>
  );
}
