import { requireAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { money, dateRu } from '@/lib/format';
import { num, str, fail, done } from '@/lib/forms';
import { margin } from '@/lib/benefits';
import { round2, product } from '@/lib/moneyMath';
import { Title, Flash } from '@/components/ui';
import Export from './Export';
const costs = {
  purchaseRate: 'Курс закупки ₽/¥ (справочно)',
  yuan: 'Закупка в ¥ (справочно)',
  goods: 'Закупка в ₽ по фактическому курсу',
  freight: 'Перевозка',
  cn: 'Доставка в Китае',
  ru: 'Доставка в России',
  pack: 'Упаковка',
  insurance: 'Страхование',
  bank: 'Эквайринг',
  tax: 'Налоги',
  returns: 'Внешние возвраты',
  ads: 'Реклама',
  other: 'Прочие расходы',
};
const numbers = {
  rate: 'Курс, ₽',
  days_min: 'От, дней',
  days_max: 'До, дней',
  minimum: 'Минимум, кг',
  volume: 'Объёмный вес, кг',
  example: 'Только для веса, кг',
  price: 'Ставка за кг или итог примера',
};
const back = '/admin/reports';
async function save(f: FormData) {
  'use server';
  const actor = await requireAdmin(),
    id = str(f, 'id'),
    carrier = f.has('method');
  const items: Record<string, number | null> = {};
  for (const key of Object.keys(carrier ? numbers : costs)) {
    const n = num(f, key);
    if (!Number.isFinite(n) || n < 0 || n > 1e9) fail(back, 'Проверьте расходы и ставки');
    items[key] = carrier && !str(f, key) ? null : n;
  }
  if (!carrier && items.purchaseRate && items.yuan) items.goods = product(items.purchaseRate, items.yuan);
  const meta = { px_author: actor.id };
  if (carrier && (!items.rate || !items.price || Number(items.days_max) < Number(items.days_min) || Number(items.example) > 10))
    fail(back, 'Проверьте курс, цену, сроки и вес');
  const { error } = carrier
    ? await db()
        .from('px_carriers')
        .update({
          ...items,
          ...meta,
          observed: str(f, 'observed'),
          currency: str(f, 'currency'),
          method: str(f, 'method'),
          services: str(f, 'services'),
          from_price: f.has('from_price'),
        })
        .eq('id', id)
    : await db()
        .from('px_costs')
        .upsert({ ref: id, items, ...meta, carrier: str(f, 'carrier'), updated_at: new Date().toISOString() });
  if (error) fail(back, 'Не удалось сохранить');
  done(back, 'Сохранено');
}
export default async function Report({ searchParams: f }: { searchParams: Record<string, string> }) {
  await requireAdmin();
  const days = [1, 7, 30, 365].includes(+f.days) ? +f.days : 30;
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const [{ data: carriers }, { data: periods }, { data: expenses }] = await Promise.all([
    db().from('px_carriers').select('*'),
    db().from('px_periods').select('*,px_usage(*)').gte('ends_at', since),
    db().from('px_costs').select('*'),
  ]);
  if (!periods || !carriers || !expenses) throw Error('Не загружены финансовые данные');
  const { data: rates } = await db().from('orders').select('id,sale:px_quote->>rate').not('px_quote', 'is', null);
  const transactions = [];
  for (let i = 0; ; i += 500) {
    const { data } = await db()
      .from('transactions')
      .select('ref_id,user_id,kind,amount,note,created_at')
      .gte('created_at', since)
      .in('kind', ['order', 'shipment', 'refund', 'subscription', 'cashback', 'referral'])
      .order('created_at')
      .order('id')
      .range(i, i + 499);
    if (!data) throw Error('Проводки недоступны');
    transactions.push(...data);
    if (data.length < 500) break;
  }
  const rows = new Map<string, { name: string; user: string; plan: string; carrier: string; sales: number; out: number; cost: any }>();
  for (const t of transactions) {
    if (!t.ref_id) continue;
    const id = t.ref_id,
      cost = expenses.find((x) => x.ref === id),
      plan = periods.find((p) => p.id === id || p.px_usage.some((x: any) => x.ref === id));
    const r = rows.get(id) ?? {
      name: t.note ?? id,
      user: t.user_id,
      plan: plan?.plan.code ?? 'Обычный',
      carrier: cost?.carrier || '—',
      sales: 0,
      out: 0,
      cost,
    };
    if (['order', 'shipment', 'subscription'].includes(t.kind)) r.sales -= t.amount;
    else r.out += t.amount;
    rows.set(id, r);
  }
  const totals = new Map<string, number[]>(),
    csv: (string | number)[][] = [['Группа', 'Оборот', 'Расходы', 'Остаток']];
  for (const [id, r] of rows) {
    const out = round2(
      r.out + Object.entries<number>(r.cost?.items ?? {}).reduce((a, [k, b]) => a + (['purchaseRate', 'yuan'].includes(k) ? 0 : b), 0),
    );
    if (f.loss && r.sales >= out) continue;
    const key = f.group === 'user' ? r.user : f.group === 'plan' ? r.plan : f.group === 'carrier' ? r.carrier : r.name + ' ' + id;
    const [a, b] = totals.get(key) ?? [0, 0];
    totals.set(key, [round2(a + r.sales), round2(b + out)]);
  }
  for (const [k, [a, b]] of totals) csv.push([k, a, b, round2(a - b)]);
  const kg = Number(f.kg) || 1;
  return (
    <div className="stack">
      <Title>Финансы и перевозчики</Title>
      <Flash error={f.error} success={f.ok} />
      <form className="card stack">
        <select name="days" defaultValue={days}>
          {['День', 'Неделя', '30 дней', '365 дней'].map((x, i) => (
            <option key={x} value={[1, 7, 30, 365][i]}>
              {x}
            </option>
          ))}
        </select>
        <select name="group" defaultValue={f.group}>
          <option value="order">Заказы и отправления</option>
          <option value="user">Клиенты</option>
          <option value="carrier">Перевозчики</option>
          <option value="plan">Подписки</option>
        </select>
        <label className="check">
          <input type="checkbox" name="loss" defaultChecked={!!f.loss} />
          Только убыточные операции
        </label>
        <button className="btn primary">Показать</button>
      </form>
      <p>Проводки за последние {days} дн. Без внесённых затрат остаток предварительный. Возвраты баланса и бонусы уже учтены.</p>
      <Export rows={csv} />
      {csv.slice(1).map(([k, a, b, c]) => (
        <div className="card break" key={k}>
          <b>{k}</b>
          <p>
            Оборот {money(a)} · расходы {money(b)} · остаток {money(c)}
          </p>
        </div>
      ))}
      <details className="card">
        <summary>Фактические затраты по операции</summary>
        {Array.from(rows, ([id, r]) => (
          <details key={id}>
            <summary>
              {r.name} · {r.cost ? 'внесены' : 'уточнить'}
            </summary>
            <form action={save} className="stack">
              <input type="hidden" name="id" value={id} />
              <input name="carrier" placeholder="Перевозчик" defaultValue={r.cost?.carrier} />
              <p>Заполните закупку в ₽ или сумму в ¥ и курс. При вводе обоих значений в юанях рубли будут пересчитаны.</p>
              {r.cost?.items.yuan > 0 && (
                <p>
                  Курсовая разница (входит в результат) ·{' '}
                  {rates?.find((x) => x.id === id)
                    ? money(product(r.cost.items.yuan, Number(rates.find((x) => x.id === id)?.sale) - r.cost.items.purchaseRate))
                    : 'уточнить курс продажи'}
                </p>
              )}
              <div className="grid-2">
                {Object.entries(costs).map(([k, v]) => (
                  <label key={k} className="field">
                    {v}
                    <input
                      type="number"
                      step={k === 'purchaseRate' ? '.0001' : '.01'}
                      min="0"
                      name={k}
                      defaultValue={r.cost?.items[k]}
                    />
                  </label>
                ))}
              </div>
              <button className="btn">Сохранить</button>
            </form>
          </details>
        ))}
      </details>
      <details className="card">
        <summary>Модель по периодам · оценка</summary>
        {periods.map((p) => {
          const sum = (k: string) =>
            p.px_usage.reduce((a: number, r: any) => a + (r.released_at ? (k === 'expense' ? (r.cancellation_expense ?? r.retained) : 0) : r[k]), 0);
          return (
            <p key={p.id}>
              {p.plan.code} · {dateRu(p.starts_at)} · {p.user_id} ·{' '}
              {money(margin(p.plan, sum('fees'), sum('expense'), sum('shipping')))}
            </p>
          );
        })}
      </details>
      <h3>Личные посылки до Москвы</h3>
      <form className="card stack">
        <select name="country" defaultValue={f.country}>
          <option value="">Все страны</option>
          {['Китай', 'Япония', 'Германия'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <input type="number" min="1" max="10" step=".001" name="kg" defaultValue={kg} />
        <input type="number" min="0" name="budget" defaultValue={f.budget} placeholder="До, ₽" />
        <input type="number" name="limit" defaultValue={f.limit} placeholder="До, дней" />
        <button className="btn">Сравнить</button>
      </form>
      {carriers.map((c) => {
        const price =
          c.price && c.rate && (!c.example || c.example === kg)
            ? product(c.price, c.rate, c.example ? 1 : Math.max(kg, c.minimum, c.volume))
            : null;
        if (
          (f.country && c.country !== f.country) ||
          (f.budget && (!price || price > +f.budget)) ||
          (f.limit && (!c.days_max || c.days_max > +f.limit))
        )
          return null;
        return (
          <div key={c.id} className="card stack">
            <a href={c.source}>
              {c.country} · {c.source}
            </a>
            <b>{price ? (c.from_price ? 'от ' : '') + money(price) : 'Уточнить'}</b>
            {c.observed && (
              <p>
                {c.method} · {c.days_min}–{c.days_max} дн. · {c.services} · {c.currency} · {dateRu(c.observed)}{' '}
                {Date.now() - Date.parse(c.observed) > 30 * 86400000 && '· устарело'}{' '}
                {c.example && '· пример для ' + c.example + ' кг'}
              </p>
            )}
            <details>
              <summary>Обновить данные источника</summary>
              <form action={save} className="stack">
                <input type="hidden" name="id" value={c.id} />
                {Object.entries({ observed: 'Дата', currency: 'Валюта', method: 'Способ', services: 'Включено' }).map(([k, v]) => (
                  <label className="field" key={k}>
                    {v}
                    <input name={k} type={k === 'observed' ? 'date' : 'text'} defaultValue={c[k]} required />
                  </label>
                ))}
                {Object.entries(numbers).map(([k, v]) => (
                  <label className="field" key={k}>
                    {v}
                    <input name={k} type="number" min="0" step="any" defaultValue={c[k]} />
                  </label>
                ))}
                <label className="check">
                  <input type="checkbox" name="from_price" defaultChecked={c.from_price} />
                  Цена «от»
                </label>
                <button className="btn">Сохранить</button>
              </form>
            </details>
          </div>
        );
      })}
    </div>
  );
}
