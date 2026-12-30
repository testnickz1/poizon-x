import { requireStaff } from '@/lib/auth';
import { db } from '@/lib/db';
import { pricing, calculate } from '@/lib/quotes';
import { money, dateRu } from '@/lib/format';
import { Title, Flash } from '@/components/ui';
import { Preview, Reserve } from './Preview';
import { saveModel, savePlan } from './actions';
export default async function Catalog({ searchParams: f }: { searchParams: Record<string, string> }) {
  const u = await requireStaff(),
    admin = u.role === 'admin';
  const [data, { data: rows }, { data: services }] = await Promise.all([
    pricing(u.id),
    db().from('px_catalog').select('*').order('model'),
    db().from('extra_services').select('id,name').eq('active', true),
  ]);
  const all = rows ?? [],
    v = all.find((x) => x.id === f.id) ?? {},
    copy = f.copy === '1';
  const filter = all.filter(
    (x) =>
      (!f.brand || x.brand === f.brand) &&
      (!f.category || x.category === f.category) &&
      [x.brand, x.model, x.sku]
        .join(' ')
        .toLowerCase()
        .includes((f.q ?? '').toLowerCase()),
  );
  if (f.sort === 'price') filter.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
  const option = (x: any) => (
    <option key={x.id} value={x.id}>
      {x.name}
    </option>
  );
  return (
    <div className="stack">
      <Title>Товары и модели</Title>
      <Flash error={f.error} success={f.ok} />
      <details open={!!f.id} className="card">
        <summary>{copy ? 'Копия' : (v.model ?? 'Новый вариант и расчёт')}</summary>
        <form action={saveModel} className="stack">
          <input type="hidden" name="id" value={copy ? '' : (v.id ?? '')} />
          <div className="grid-2">
            {Object.entries({
              category: 'Категория',
              brand: 'Бренд',
              model: 'Модель',
              color: 'Расцветка',
              sku: 'Артикул',
              size: 'Размер',
              url: 'Ссылка',
              photo: 'Фото HTTPS',
              dimensions: 'Габариты, см',
            }).map(([k, title]) => (
              <label key={k} className="field">
                {title}
                <input name={k} defaultValue={v[k] ?? ''} />
              </label>
            ))}
            {Object.entries({ grid: ['EU', 'US', 'UK', 'CM'], currency: ['CNY', 'RUB'], status: ['draft', 'active', 'archived'] }).map(
              ([k, list]) => (
                <label className="field" key={k}>
                  {k === 'grid' ? 'Сетка' : k === 'currency' ? 'Валюта' : 'Статус · черновик / активен / архив'}
                  <select name={k} defaultValue={copy && k === 'status' ? 'draft' : v[k]}>
                    {k === 'grid' && <option />}
                    {list.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
              ),
            )}
            {Object.entries({
              price: 'Цена клиенту',
              purchase: 'Закупка',
              net: 'Без коробки, кг',
              packed: 'Оценка с коробкой, кг',
              actual: 'Факт, кг',
              handling: 'Обработка для расчёта, ₽',
            }).map(([k, title]) => (
              <label className="field" key={k}>
                {title}
                <input
                  name={k}
                  type="number"
                  step={['net', 'packed', 'actual'].includes(k) ? '.001' : '.01'}
                  min="0"
                  defaultValue={k === 'handling' ? data.s.px_handling : (v[k] ?? '')}
                />
              </label>
            ))}
            {['rule_id', 'model_rule'].map((k) => (
              <label className="field" key={k}>
                {k === 'rule_id' ? 'Комиссия варианта' : 'Комиссия модели'}
                <select name={k} defaultValue={v[k] ?? ''}>
                  <option value="">По приоритету</option>
                  {data.config.rules.map(option)}
                </select>
              </label>
            ))}
          </div>
          <p>Доступные тарифы и услуги · пусто означает все</p>
          {Object.entries({ tariffs: data.config.tariffs, services: services ?? [] }).map(([k, list]) => (
            <div key={k}>
              {list.map((x) => (
                <label className="check" key={x.id}>
                  <input type="checkbox" name={k} value={x.id} defaultChecked={v[k]?.includes(x.id)} />
                  {x.name}
                </label>
              ))}
            </div>
          ))}
          <label className="field">
            Доставка для оценки<select name="delivery">{data.config.tariffs.map(option)}</select>
          </label>
          <Preview />
          {admin && <button className="btn primary">Сохранить</button>}
        </form>
      </details>
      <form className="card stack">
        <input name="q" defaultValue={f.q} placeholder="Модель или артикул" />
        <div className="inline-form">
          {['category', 'brand'].map((k) => (
            <select name={k} key={k} defaultValue={f[k]}>
              <option value="">{k === 'brand' ? 'Все бренды' : 'Все категории'}</option>
              {Array.from(new Set(all.map((x) => x[k]).filter(Boolean))).map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          ))}
        </div>
        <select name="sort" defaultValue={f.sort}>
          <option value="model">По модели</option>
          <option value="price">По цене</option>
        </select>
        <button className="btn">Найти</button>
      </form>
      <div className="grid-2">
        {filter.map((x) => {
          const override = [x.rule_id, x.model_rule].map((id) => data.config.rules.find((r) => r.id === id)).find(Boolean);
          const e = x.price
            ? calculate(
                data,
                {
                  priceCny: x.price,
                  qty: 1,
                  currency: x.currency,
                  weightKg: x.actual ?? x.packed ?? 0,
                  category: x.category,
                  override,
                  tariffId: x.tariffs?.[0] ?? data.config.tariffs[0]?.id,
                },
                true,
              ).e
            : null;
          return (
            <div key={x.id} className="card stack">
              {x.photo && <img src={x.photo} width="68" height="68" alt="" referrerPolicy="no-referrer" />}
              <b>
                {x.brand} {x.model} · {x.status}
              </b>
              <span>
                {x.color} {x.sku} {x.grid} {x.size} · {dateRu(x.updated_at)}
              </span>
              <p>
                {x.price ?? 'Уточнить'} {x.currency} · {x.actual ?? x.packed ?? '—'} кг · комиссия {e ? money(e.commission) : '—'} ·
                клиенту {e ? '≈ ' + money(e.total) : 'Уточнить'} {!x.packed && !x.actual && ' · доставка уточняется'}
              </p>
              <div className="row between">
                <a href={'?id=' + x.id}>Открыть</a>
                {admin && <a href={'?copy=1&id=' + x.id}>Копировать</a>}
              </div>
            </div>
          );
        })}
      </div>
      {admin &&
        data.plans.map((t) => (
          <details key={t.code} className="card">
            <summary>
              X {t.code} · {money(t.price)}
            </summary>
            <form action={savePlan} className="stack">
              <input type="hidden" name="code" value={t.code} />
              <input type="hidden" name="version" value={t.version} />
              {Object.entries({
                price: 'Цена',
                low: 'От',
                high: 'До',
                budget: 'Лимит экономии на сборах за месяц, ₽',
                reserve: 'Резерв',
                cap: 'Лимит скидки на доставку за месяц, ₽',
                cashback_pct: 'Кэшбэк за товары, % (для новых периодов)',
              }).map(([k, title]) => (
                <label key={k} className="field">
                  {k === 'budget' && t.code === 'BLACK' ? 'Экономия без лимита (0)' : title}
                  <input
                    type="number"
                    min="0"
                    step=".01"
                    name={k}
                    readOnly={(['low','high','budget'].includes(k) && t.code === 'BLACK') || (k === 'cap' && t.code !== 'BLACK')}
                    max={k === 'cashback_pct' ? 100 : undefined}
                    defaultValue={String(t[k as keyof typeof t] ?? '')}
                    required={k !== 'high'}
                  />
                </label>
              ))}
              <label className="field">
                Привилегии
                <textarea name="features" defaultValue={t.features} />
              </label>
              <p className="small">
                Дополнительно можно указать объединение посылок, поиск по фото, хранение, помощь с возвратами, ранний доступ к акциям,
                закрытые предложения, уведомления о цене, реферальные и праздничные бонусы. Платные услуги отмечайте в разделе цен.
              </p>
              <Reserve />
              <button className="btn primary">Сохранить для новых периодов</button>
            </form>
          </details>
        ))}
    </div>
  );
}
