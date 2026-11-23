import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { SHIPMENT_STATUS, SHIPMENT_FLOW, dateRu, kg, money } from '@/lib/format';
import { payShipment, cancelShipment } from '../../actions';
import Submit from '@/components/Submit';
import Copy from '@/components/Copy';
import { Badge, Flash, KV, Photos, Timeline, Title } from '@/components/ui';

export default async function ShipmentPage({ params, searchParams }: { params: { id: string }; searchParams: { error?: string } }) {
  const u = await requireUser();
  const { data: s } = await db().from('shipments').select('*').eq('id', params.id).eq('user_id', u.id).maybeSingle();
  if (!s) notFound();
  const { data: parcels } = await db().from('parcels').select('id,no,title,weight_kg,photo_urls').eq('shipment_id', s.id).eq('user_id', u.id);
  const st = SHIPMENT_STATUS[s.status];
  const steps = SHIPMENT_FLOW.map((k) => ({ key: k, label: SHIPMENT_STATUS[k].label }));

  return (
    <div className="stack">
      <Title action={<Badge tone={st.tone}>{st.label}</Badge>}>Отправление #{s.no}</Title>
      <Flash error={searchParams.error} />

      <div className="card">
        <KV k="Способ">{s.method || '—'}</KV>
        <KV k="Создано">{dateRu(s.created_at)}</KV>
        <KV k="Вес">{s.weight_kg != null ? kg(s.weight_kg) : 'после взвешивания'}</KV>
        <KV k="Стоимость">{s.cost_rub != null ? money(s.cost_rub) : 'рассчитывается'}</KV>
        {s.track && (
          <div className="kv">
            <span>Трек</span>
            <span className="row" style={{ justifyContent: 'flex-end' }}>
              {s.track} <Copy text={s.track} />
            </span>
          </div>
        )}
        <div className="small muted" style={{ marginTop: 8 }}>Адрес: {s.address_text}</div>
        {s.comment && <div className="small muted">Комментарий: {s.comment}</div>}
      </div>

      {s.status === 'priced' && (
        <form action={payShipment} className="card stack">
          <input type="hidden" name="id" value={s.id} />
          <Submit confirm={`Списать ${money(s.cost_rub)} с баланса?`}>Оплатить {money(s.cost_rub)} с баланса</Submit>
          <div className="small muted center">
            На балансе {money(u.balance)} · <Link href="/more/balance" style={{ color: 'var(--accent)' }}>Пополнить</Link>
          </div>
        </form>
      )}

      <div className="card">
        <h3>Товары</h3>
        {(parcels ?? []).length === 0 && <p className="small muted mt">Посылок нет</p>}
        {(parcels ?? []).map((p) => (
          <div key={p.id} style={{ marginTop: 10 }}>
            <div className="row between">
              <span>{p.title || 'Посылка'} <span className="muted small">#{p.no}</span></span>
              {p.weight_kg != null && <span className="small muted">{kg(p.weight_kg)}</span>}
            </div>
            <Photos urls={p.photo_urls} />
          </div>
        ))}
      </div>

      {s.status !== 'cancelled' && (
        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Статус</h3>
          <Timeline steps={steps} current={s.status} />
        </div>
      )}

      {(s.status === 'requested' || s.status === 'priced') && (
        <form action={cancelShipment}>
          <input type="hidden" name="id" value={s.id} />
          <Submit className="btn danger block" confirm="Отменить отправление? Посылки вернутся на склад.">Отменить отправление</Submit>
        </form>
      )}
    </div>
  );
}