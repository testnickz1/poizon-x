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

export default async function AdminOrder({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { error?: string; ok?: string };
}) {
  const staff = await requireStaff();
  const { data: catalog } = await db()
    .from('px_catalog')
    .select('id,brand,model,color,sku,size,price,currency')
    .eq('status', 'active');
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
          <a href={o.url} target="_blank" rel="noreferrer" className="break small" style={{ color: 'var(--accent)' }}>
            {o.url}
          </a>
          <div className="mt">
            {o.px_quote?.features && <KV k={'X ' + o.px_quote.code}>{o.px_quote.features}</KV>}
            {o.px_quote?.code === 'BLACK' && <p className="small">Фото и видео, проверка размера, цвета и артикула, защитная упаковка. Персональный менеджер и максимальный приоритет.</p>}
            <KV k="Площадка">{PLATFORMS[o.platform] ?? o.platform}</KV>
            <KV k="Размер">{o.size || '—'}</KV>
            <KV k="Цвет">{o.color || '—'}</KV>
            {o.variant && <KV k="Вариант (старый формат)">{o.variant}</KV>}
            <KV k="Цена от клиента">{o.client_price_cny != null ? cny(o.client_price_cny) + ' за шт.' : '—'}</KV>
            {o.px_request?.selection && <p>Допуслуги · {o.px_request.requested?.join(', ') || 'не выбраны'}</p>}
            {o.px_request && (
              <p>
                Оценка заявки {money(o.px_request.estimated)} · {o.px_request.currency} · {o.px_request.category} ·{' '}
                {o.px_request.weightKg || 'вес уточняется'}
              </p>
            )}
            {o.px_quote && (
              <p>
                {o.px_quote.code} · товары {money(o.px_quote.goods)} · сборы {money(o.px_quote.fees)} · скидка на сборы{' '}
                {money(Math.max(0, o.px_quote.ordinary - o.total_rub))} · маржа по введённым расходам {money(o.total_rub - o.px_quote.actual)}
              </p>
            )}
            <KV k="Количество">{o.qty} шт.</KV>
            <KV k="Создан">{dateRu(o.created_at)}</KV>
            {o.total_rub != null && <KV k="Итого">{money(o.total_rub)}</KV>}
          </div>
          {o.comment && <p className="small muted">Комментарий клиента: {o.comment}</p>}
        </div>
        <div className="card">
          <KV k="Клиент">
            <Link href={`/admin/users/${u.id}`} style={{ color: 'var(--accent)' }}>
              {clientCode(u.client_no)} · {u.name}
            </Link>
          </KV>
          <KV k="Баланс клиента">{money(u.balance)}</KV>
          {o.price_cny != null && <KV k="Цена за шт.">{cny(o.price_cny)}</KV>}
          {o.rate != null && <KV k="Курс">{o.rate}</KV>}
          {Number(o.service_fee) > 0 && <KV k="Сборы">{money(o.service_fee)}</KV>}
        </div>
      </div>

      {canCalc && (
        <form action={calcOrder} className="card stack">
          <h3>Расчёт</h3>
          <input type="hidden" name="id" value={o.id} />
          <label className="field">
            <span>Название товара</span>
            <input type="text" name="title" defaultValue={o.title ?? ''} />
          </label>
          <label className="field">
            <span>
              Цена за штуку · {o.px_request?.currency ?? 'CNY'} · курс {s.cny_rate}
            </span>
            <input
              name="price_cny"
              type="number"
              step=".01"
              min=".01"
              defaultValue={o.px_quote?.unitPrice ?? o.px_request?.priceCny ?? o.price_cny ?? o.client_price_cny}
            />
          </label>

          {o.px_request && (
            <>
              {(o.px_quote?.others ?? o.px_request.others ?? []).map((x: import('@/lib/pricing').Position, i: number) => (
                <div key={i} className="card stack">
                  <a href={x.url} className="break">
                    {x.url}
                  </a>
                  <p>
                    {x.variant} · {x.qty} шт. · {x.currency}
                  </p>
                  <input type="hidden" name="item_url" value={x.url} />
                  <input type="hidden" name="item_variant" value={x.variant} />
                  <input type="hidden" name="item_qty" value={x.qty} />
                  <input type="hidden" name="item_currency" value={x.currency} />
                  <label className="field">
                    Цена за штуку
                    <input name="item_price" type="number" step=".01" min=".01" defaultValue={x.priceCny} required />
                  </label>
                  <label className="field">
                    Категория
                    <input name="item_category" defaultValue={x.category} />
                  </label>
                  <label className="field">
                    Вес, кг
                    <input name="item_weight" type="number" step=".001" min="0" defaultValue={x.weight} />
                  </label>
                </div>
              ))}
              <label className="field">
                <span>Вариант из каталога заменит цену</span>
                <select name="variant_id" defaultValue={o.px_quote?.variant ?? ''}>
                  <option value="">Вручную</option>
                  {catalog?.map((v) => (
                    <option key={v.id} value={v.id}>
                      {[v.brand, v.model, v.color, v.sku, v.size, v.price ?? 'Уточнить', v.currency].join(' ')}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Категория</span>
                <input name="category" defaultValue={o.px_request.category} />
              </label>
              <label className="field">
                <span>Вес с упаковкой, кг</span>
                <input type="number" name="weight" step=".001" min="0" defaultValue={o.px_request.weightKg} />
              </label>
              <label className="field">
                <span>Обработка, склад, упаковка и резервы, ₽</span>
                <input
                  type="number"
                  name="handling"
                  min="0"
                  step=".01"
                  required
                  defaultValue={o.px_quote?.handling ?? s.px_handling}
                />
              </label>
              <label className="field">
                <span>Полные расходы на выкуп и обслуживание, ₽</span>
                <input type="number" name="actual" min=".01" step=".01" required defaultValue={o.px_quote?.actual} />
              </label>
              {staff.role === 'admin' && (
                <label className="field">
                  <span>Решение при ручной проверке</span>
                  <input name="review" />
                </label>
              )}
            </>
          )}
          <label className="check">
            <input type="checkbox" name="covered" required /> Покрытие полной стоимости подтверждено
          </label>
          <label className="field">
            <span>Комментарий клиенту</span>
            <textarea name="manager_note" defaultValue={o.manager_note ?? ''} />
          </label>
          <Submit>Рассчитать и уведомить ({o.qty} шт.)</Submit>
          <p className="xs muted">
            {o.px_request ? 'Сборы входят в выкуп. Доставка по факту.' : 'Старый заказ — сборы при отправке.'}
          </p>
        </form>
      )}

      {!locked && (
        <form action={setOrderStatus} className="card stack">
          <h3>Статус, трек и вес</h3>
          <label className="check">
            <input type="checkbox" name="verify_cover" /> Проверено полное покрытие для выкупа и отправки на склад
          </label>
          {canCalc && <p className="small muted">Перед выкупом проверьте оплату и страховое покрытие.</p>}
          <input type="hidden" name="id" value={o.id} />
          <div className="inline-form">
            <label className="field">
              <span>Фактические расходы для отчёта, ₽. Лимит восстановится полностью</span>
              <input name="incurred" type="number" step=".01" min="0" defaultValue="0" />
            </label>
            <label className="field">
              <span>Статус</span>
              <select name="status" defaultValue={canCalc ? '' : o.status}>
                {canCalc && <option value="">Выберите новый статус…</option>}
                {Object.entries(ORDER_STATUS)
                  .filter(([k]) => k !== 'new' && k !== 'priced')
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field">
              <span>Трек (пусто — создастся сам)</span>
              <input type="text" name="track" defaultValue={parcelTrack ?? ''} placeholder="Сгенерируется автоматически" />
            </label>
            <label className="field">
              <span>Вес, кг (для «На складе»)</span>
              <input type="number" step="0.001" min="0" name="weight" />
            </label>
          </div>
          <label className="field">
            <span>Фото</span>
            <input type="file" name="photos" accept="image/*" multiple />
          </label>
          <Submit>Сохранить статус и уведомить</Submit>
        </form>
      )}

      {o.status === 'priced' && (
        <form action={setOrderStatus} className="card">
          <input type="hidden" name="id" value={o.id} />
          <input type="hidden" name="status" value="cancelled" />
          <Submit className="btn danger" confirm="Отменить заказ?">
            Отменить заказ
          </Submit>
        </form>
      )}
      {o.status === 'new' && (
        <form action={setOrderStatus} className="card">
          <input type="hidden" name="id" value={o.id} />
          <input type="hidden" name="status" value="cancelled" />
          <Submit className="btn danger" confirm="Отменить заказ?">
            Отменить заказ
          </Submit>
        </form>
      )}

      {o.photo_urls?.length > 0 && (
        <div className="card">
          <h3>Фото</h3>
          <Photos urls={o.photo_urls} />
        </div>
      )}
    </div>
  );
}
