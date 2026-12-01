import Link from 'next/link';
import { requireStaff } from '@/lib/auth';
import { notFound } from 'next/navigation';
import { db, User } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { ORDER_STATUS, PLATFORMS, cny, dateRu, money } from '@/lib/format';
import { clientCode } from '@/lib/config';
import { calcOrder, setOrderStatus } from '../../actions';
import Submit from '@/components/Submit';
import { Badge, Flash, KV, Photos, Title } from '@/components/ui';

export default async function AdminOrder({ params, searchParams }: { params: { id: string }; searchParams: { error?: string; ok?: string } }) {
  await requireStaff();
  const { data: o } = await db().from('orders').select('*').eq('id', params.id).maybeSingle();
  if (!o) notFound();
  const [{ data: user }, s, { data: parcel }] = await Promise.all([
    db().from('users').select('*').eq('id', o.user_id).single(),
    getSettings(),
    db().from('parcels').select('track').eq('order_id', o.id).maybeSingle(),
  ]);
  const parcelTrack: string | null = parcel?.track ?? null;
  const u = user as User;
  const st = ORDER_STATUS[o.status];
  const canCalc = o.status === 'new' || o.status === 'priced';
  const locked = o.status === 'cancelled';

  return (
    <div className="stack">
      <Title action={<Badge tone={st.tone}>{st.label}</Badge>}>Заказ #{o.no}</Title>
      <Flash error={searchParams.error} success={searchParams.ok} />

      <div className="grid-2">
        <div className="card">
          <a href={o.url} target="_blank" rel="noreferrer" className="break small" style={{ color: 'var(--accent)' }}>{o.url}</a>
          <div className="mt">
            <KV k="Площадка">{PLATFORMS[o.platform] ?? o.platform}</KV>
            <KV k="Размер">{o.size || '—'}</KV>
            <KV k="Цвет">{o.color || '—'}</KV>
            {o.variant && <KV k="Вариант (старый формат)">{o.variant}</KV>}
            <KV k="Цена от клиента">{o.client_price_cny != null ? cny(o.client_price_cny) + ' за шт.' : '—'}</KV>
            <KV k="Количество">{o.qty} шт.</KV>
            <KV k="Создан">{dateRu(o.created_at)}</KV>
            {o.total_rub != null && <KV k="Итого">{money(o.total_rub)}</KV>}
          </div>
          {o.comment && <p className="small muted">Комментарий клиента: {o.comment}</p>}
        </div>
        <div className="card">
          <KV k="Клиент"><Link href={`/admin/users/${u.id}`} style={{ color: 'var(--accent)' }}>{clientCode(u.client_no)} · {u.name}</Link></KV>
          <KV k="Баланс клиента">{money(u.balance)}</KV>
          {o.price_cny != null && <KV k="Цена за шт.">{cny(o.price_cny)}</KV>}
          {o.rate != null && <KV k="Курс">{o.rate}</KV>}
          {Number(o.service_fee) > 0 && <KV k="Комиссия (старый расчёт)">{money(o.service_fee)}</KV>}
        </div>
      </div>

      {canCalc && (
        <form action={calcOrder} className="card stack">
          <h3>Расчёт</h3>
          <input type="hidden" name="id" value={o.id} />
          <label className="field"><span>Название товара</span><input type="text" name="title" defaultValue={o.title ?? ''} /></label>
          <div className="inline-form">
            <label className="field"><span>Цена за шт., ¥</span><input type="number" step="0.01" min="0" name="price_cny" defaultValue={o.price_cny ?? o.client_price_cny ?? ''} required /></label>
            <label className="field"><span>Курс</span><input type="number" step="0.0001" min="0" name="rate" defaultValue={o.rate ?? s.cny_rate} required /></label>
          </div>
          <label className="field"><span>Комментарий клиенту</span><textarea name="manager_note" defaultValue={o.manager_note ?? ''} /></label>
          <Submit>Рассчитать и уведомить ({o.qty} шт.)</Submit>
          <p className="xs muted">Итого = цена × кол-во × курс. Комиссия, страховка и доставка добавляются позже, при расчёте отправления.</p>
        </form>
      )}

      {!locked && (
        <form action={setOrderStatus} className="card stack">
          <h3>Статус, трек и вес</h3>
          {canCalc && (
            <p className="small muted">
              Заказ ещё не оплачен клиентом с баланса. Смена статуса не спишет деньги: используйте её, если оплата прошла вне приложения.
            </p>
          )}
          <input type="hidden" name="id" value={o.id} />
          <div className="inline-form">
            <label className="field">
              <span>Новый статус</span>
              <select name="status" defaultValue={canCalc ? '' : o.status}>
                {canCalc && <option value="">Выберите новый статус…</option>}
                {Object.entries(ORDER_STATUS).filter(([k]) => k !== 'new' && k !== 'priced').map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </label>
            <label className="field"><span>Трек (пусто — создастся сам)</span><input type="text" name="track" defaultValue={parcelTrack ?? ''} placeholder="Сгенерируется автоматически" /></label>
            <label className="field"><span>Вес, кг (для «На складе»)</span><input type="number" step="0.001" min="0" name="weight" /></label>
          </div>
          <label className="field"><span>Фото</span><input type="file" name="photos" accept="image/*" multiple /></label>
          <Submit>Сохранить статус и уведомить</Submit>
        </form>
      )}

      {o.status === 'priced' && (
        <form action={setOrderStatus} className="card">
          <input type="hidden" name="id" value={o.id} />
          <input type="hidden" name="status" value="cancelled" />
          <Submit className="btn danger" confirm="Отменить заказ?">Отменить заказ</Submit>
        </form>
      )}
      {o.status === 'new' && (
        <form action={setOrderStatus} className="card">
          <input type="hidden" name="id" value={o.id} />
          <input type="hidden" name="status" value="cancelled" />
          <Submit className="btn danger" confirm="Отменить заказ?">Отменить заказ</Submit>
        </form>
      )}

      {o.photo_urls?.length > 0 && <div className="card"><h3>Фото</h3><Photos urls={o.photo_urls} /></div>}
    </div>
  );
}