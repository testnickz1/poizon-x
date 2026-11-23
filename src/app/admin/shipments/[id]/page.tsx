import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db, User } from '@/lib/db';
import { SHIPMENT_STATUS, dateRu, kg, money } from '@/lib/format';
import { clientCode } from '@/lib/config';
import { calcShipment, setShipmentStatus } from '../../actions';
import Submit from '@/components/Submit';
import { Badge, Flash, KV, Photos, Title } from '@/components/ui';

export default async function AdminShipment({ params, searchParams }: { params: { id: string }; searchParams: { error?: string; ok?: string } }) {
  const { data: s } = await db().from('shipments').select('*').eq('id', params.id).maybeSingle();
  if (!s) notFound();
  const [{ data: user }, { data: parcels }] = await Promise.all([
    db().from('users').select('*').eq('id', s.user_id).single(),
    db().from('parcels').select('id,no,title,weight_kg,photo_urls').eq('shipment_id', s.id),
  ]);
  const u = user as User;
  const st = SHIPMENT_STATUS[s.status];
  const total = (parcels ?? []).reduce((a, p) => a + (Number(p.weight_kg) || 0), 0);
  const canCalc = s.status === 'requested' || s.status === 'priced';
  const closed = s.status === 'cancelled' || s.status === 'delivered';

  return (
    <div className="stack">
      <Title action={<Badge tone={st.tone}>{st.label}</Badge>}>Отправление #{s.no}</Title>
      <Flash error={searchParams.error} success={searchParams.ok} />

      <div className="grid-2">
        <div className="card">
          <KV k="Клиент"><Link href={`/admin/users/${u.id}`} style={{ color: 'var(--accent)' }}>{clientCode(u.client_no)} · {u.name}</Link></KV>
          <KV k="Баланс клиента">{money(u.balance)}</KV>
          <KV k="Способ">{s.method || '—'}</KV>
          <KV k="Создано">{dateRu(s.created_at)}</KV>
          <KV k="Вес (клиентский итог)">{kg(total)}</KV>
          <KV k="Вес после упаковки">{s.weight_kg != null ? kg(s.weight_kg) : '—'}</KV>
          <KV k="Стоимость">{s.cost_rub != null ? money(s.cost_rub) : '—'}</KV>
          <KV k="Трек">{s.track || '—'}</KV>
        </div>
        <div className="card">
          <div className="small muted">Адрес</div>
          <p>{s.address_text}</p>
          {s.comment && <p className="small muted" style={{ marginTop: 8 }}>Комментарий: {s.comment}</p>}
        </div>
      </div>

      <div className="card">
        <h3>Посылки</h3>
        {(parcels ?? []).map((p) => (
          <div key={p.id} style={{ marginTop: 10 }}>
            <div className="row between"><span>#{p.no} · {p.title || 'Посылка'}</span><span className="muted small">{p.weight_kg != null ? kg(p.weight_kg) : '—'}</span></div>
            <Photos urls={p.photo_urls} />
          </div>
        ))}
        {(parcels ?? []).length === 0 && <p className="small muted mt">Посылок нет</p>}
      </div>

      {canCalc && (
        <form action={calcShipment} className="card stack">
          <h3>Расчёт</h3>
          <input type="hidden" name="id" value={s.id} />
          <div className="inline-form">
            <label className="field"><span>Вес после упаковки, кг</span><input type="number" step="0.001" min="0" name="weight" defaultValue={s.weight_kg ?? (total || '')} required /></label>
            <label className="field"><span>Стоимость, ₽</span><input type="number" step="1" min="0" name="cost" defaultValue={s.cost_rub ?? ''} required /></label>
          </div>
          <Submit>Рассчитать и уведомить</Submit>
        </form>
      )}

      {!closed && (
        <form action={setShipmentStatus} className="card stack">
          <h3>Статус</h3>
          <input type="hidden" name="id" value={s.id} />
          <div className="inline-form">
            <label className="field">
              <span>Новый статус</span>
              <select name="status" defaultValue={s.status}>
                {Object.entries(SHIPMENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </label>
            <label className="field"><span>Трек</span><input type="text" name="track" defaultValue={s.track ?? ''} /></label>
          </div>
          <Submit>Сохранить статус и уведомить</Submit>
          <p className="xs muted">«Получено» начислит кешбэк, вес и реферальный бонус (один раз). «Отменено» вернёт деньги, если отправление оплачено, и вернёт посылки на склад.</p>
        </form>
      )}
    </div>
  );
}