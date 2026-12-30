import { membership } from '@/lib/quotes';
import { product } from '@/lib/moneyMath';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { ORDER_STATUS, ORDER_FLOW, PLATFORMS, cny, dateRu, money } from '@/lib/format';
import { payOrder, cancelOrder } from '../../actions';
import Submit from '@/components/Submit';
import { Badge, Flash, KV, Photos, Timeline, Title } from '@/components/ui';

export default async function OrderPage({ params, searchParams }: { params: { id: string }; searchParams: { error?: string } }) {
  const u = await requireUser();
  const { data: o } = await db().from('orders').select('*').eq('id', params.id).eq('user_id', u.id).maybeSingle();
  if (!o) notFound();
  const pct = o.status === 'priced' ? (await membership(u.id))?.plan.cashback_pct ?? 0 : o.cashback_pct;
  const st = ORDER_STATUS[o.status];
  const steps = ORDER_FLOW.map((k) => ({ key: k, label: ORDER_STATUS[k].label }));
  const priced = (o.px_quote || o.price_cny != null) && o.total_rub != null;

  return (
    <div className="stack">
      <Title action={<Badge tone={st.tone}>{st.label}</Badge>}>Заказ #{o.no}</Title>
      <Flash error={searchParams.error} />

      <div className="card">
        <a href={o.url} target="_blank" rel="noreferrer" className="break small" style={{ color: 'var(--accent)' }}>
          {o.url}
        </a>
        {o.title && <h3 style={{ marginTop: 8 }}>{o.title}</h3>}
        <div className="mt">
          <KV k="Площадка">{PLATFORMS[o.platform] ?? o.platform}</KV>
          {o.size && <KV k="Размер">{o.size}</KV>}
          {o.color && <KV k="Цвет">{o.color}</KV>}
          {o.variant && <KV k="Вариант">{o.variant}</KV>}
          {o.px_request?.currency === 'RUB' && <KV k="Цена по вашим данным">{money(o.px_request.priceCny)}</KV>}
          {o.client_price_cny != null && <KV k="Цена по вашим данным">{cny(o.client_price_cny)} за шт.</KV>}
          <KV k="Количество">{o.qty} шт.</KV>
          {(o.px_quote?.others ?? o.px_request?.others ?? []).map((x: import('@/lib/pricing').Position, i: number) => (
            <div key={i} className="small">
              <a href={x.url}>
                Позиция {i + 2} · {x.variant}
              </a>{' '}
              · {x.priceCny} {x.currency} × {x.qty}
            </div>
          ))}
          <KV k="Создан">{dateRu(o.created_at)}</KV>
        </div>
        {o.comment && (
          <p className="small muted" style={{ marginTop: 6 }}>
            Ваш комментарий: {o.comment}
          </p>
        )}
      </div>

      {priced && (
        <div className="card">
          <h3>Расчёт</h3>
          <div className="mt">
            <KV k="Цена за шт.">{o.px_quote?.currency === 'RUB' ? money(o.px_quote.unitPrice) : cny(o.price_cny)}</KV>
            <KV k="Количество">× {o.qty}</KV>
            <KV k="Курс">{o.px_quote?.rate ?? o.rate} ₽/¥</KV>
            {o.px_quote && <KV k="Дата расчёта">{dateRu(o.px_quote.date)}</KV>}
            {o.px_quote && (
              <>
                <KV k="Обычный выкуп">{money(o.px_quote.ordinary)}</KV>
                <KV k="Тариф">
                  {o.px_quote.code} {o.px_quote.reason}
                </KV>
                <KV k="Комиссия">{money(o.px_quote.fee)}</KV>
                <KV k="Страховой сбор">{money(o.px_quote.insurance)}</KV>
                {o.px_quote.extra > 0 && <KV k="Доплата">{money(o.px_quote.extra)}</KV>}
                <KV k="Экономия">{money(o.px_quote.saving)}</KV>
                 {o.px_quote.period && <KV k="Лимит после оплаты">{o.px_quote.remaining === null ? 'Без лимита' : money(o.px_quote.remaining)}</KV>}
                <p>
                  {o.px_quote.tariff} ·{' '}
                  {o.px_quote.estimate == null ? 'Доставка уточняется' : 'Доставка отдельно ≈ ' + money(o.px_quote.estimate)}
                </p>
              </>
            )}
            {!o.px_quote && Number(o.service_fee) > 0 && <KV k="Комиссия">{money(o.service_fee)}</KV>}
            {pct != null && o.px_quote?.goods != null && o.status !== 'cancelled' && (
              <KV k={o.cashback_paid ? 'Кэшбэк за товары' : 'Кэшбэк при приёмке'}>
                {money(product(Number(o.px_quote.goods), Number(pct), 0.01))} · {pct}%
              </KV>
            )}
            <KV k="Итого">
              <b style={{ fontSize: 18 }}>{money(o.total_rub)}</b>
            </KV>
          </div>
        </div>
      )}

      {o.manager_note && (
        <div className="card">
          <div className="small muted">Комментарий менеджера</div>
          <p className="pre">{o.manager_note}</p>
        </div>
      )}

      {o.status === 'priced' && (
        <form action={payOrder} className="card stack">
          <input type="hidden" name="id" value={o.id} />
          <input type="hidden" name="revision" value={o.px_quote?.version ?? ''} />
          <input type="hidden" name="expected" value={String(o.total_rub)} />
          <Submit confirm={`Списать ${money(o.total_rub)} с баланса?`}>Оплатить {money(o.total_rub)} с баланса</Submit>
          <div className="small muted center">
            На балансе {money(u.balance)} ·{' '}
            <Link href="/more/balance" style={{ color: 'var(--accent)' }}>
              Пополнить
            </Link>
          </div>
        </form>
      )}

      {o.photo_urls?.length > 0 && (
        <div className="card">
          <h3>Фото</h3>
          <Photos urls={o.photo_urls} />
        </div>
      )}

      {o.status !== 'cancelled' && (
        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Статус</h3>
          <Timeline steps={steps} current={o.status} />
        </div>
      )}

      {o.status === 'at_warehouse' && (
        <Link href="/shipments/new" className="btn primary block">
          Создать отправление
        </Link>
      )}

      {(o.status === 'new' || o.status === 'priced') && (
        <form action={cancelOrder}>
          <input type="hidden" name="id" value={o.id} />
          <Submit className="btn danger block" confirm="Отменить заказ?">
            Отменить заказ
          </Submit>
        </form>
      )}
    </div>
  );
}
