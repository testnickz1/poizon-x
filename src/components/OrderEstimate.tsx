'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BadgePercent } from 'lucide-react';
import { serviceAvailable, serviceValueLabel } from '@/lib/extras';
import { product, round2 } from '@/lib/moneyMath';
import { positions } from '@/lib/positions';
import { preview } from '@/app/(app)/benefits';
import { money } from '@/lib/format';
import type { Choices } from './PriceCalculator';

export default function OrderEstimate({ choices }: { choices: Choices }) {
  const [items, change] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState(choices.tariffs[0]?.name ?? '');
  const [category, setCategory] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const [result, set] = useState<Awaited<ReturnType<typeof preview>>>();
  useEffect(() => {
    const form = ref.current?.closest('form');
    if (!form) return;
    let timer: ReturnType<typeof setTimeout>,
      version = 0;
    function read() {
      const seq = ++version;
      clearTimeout(timer);
      setBusy(false);
      set(undefined);
      const fd = new FormData(form!);
      setMethod(choices.tariffs.find((t) => t.id === fd.get('tariffId'))?.name ?? '');
      setCategory(String(fd.get('category') ?? ''));
      const price = Number(fd.get('price_cny'));
      if (price <= 0) return;
      setBusy(true);
      timer = setTimeout(async () => {
        const r = await preview(
          price,
          Number(fd.get('qty')),
          Number(fd.get('weight')),
          fd.get('currency') === 'RUB' ? 'RUB' : 'CNY',
          String(fd.get('category')),
          String(fd.get('tariffId')),
          positions(fd),
          { services: fd.getAll('optional_service').map(String) },
        );
        if (seq === version) {
          setBusy(false);
          set(r);
        }
      }, 350);
    }
    read();
    form.addEventListener('input', read);
    return () => {
      version++;
      clearTimeout(timer);
      form.removeEventListener('input', read);
    };
  }, [items]);
  // Compare identical baskets. Monthly membership is paid separately.
  const orders = (result?.options ?? []).map(q => ({...q, orderSaving:round2(q.ordinary-q.total)}));
  const standard = orders[0];
  const activeOffer = orders.find(q => q.code === choices.active);
  const rateFor = (code?: string) => choices.cashback.find(x => x.code === code)?.pct ?? 0;
  const rate = rateFor(choices.active);
  const plus = orders.find((x) => x.code === 'PLUS');
  const availableServices = choices.services.filter((x) => serviceAvailable(x, method, category));
  const best = orders.filter((q) => q.available && !q.review).sort((a, b) => a.total - b.total)[0];
  return (
    <div ref={ref} className="stack">
      <div className="inline-form">
        <label className="field">
          <span>Валюта цены</span>
          <select name="currency">
            <option>CNY</option>
            <option>RUB</option>
          </select>
        </label>
        <label className="field">
          <span>Общий вес с упаковкой, кг</span>
          <input type="number" step=".001" min="0" name="weight" placeholder="Неизвестен" />
        </label>
      </div>
      <label className="field">
        <span>Категория</span>
        <select name="category">
          <option value="">Выберите категорию</option>
          {choices.categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Доставка</span>
        <select name="tariffId" required>
          {choices.tariffs.map((t) => (
            <option value={t.id} key={t.id}>
              {t.name} · {t.per_kg} ₽/кг · {t.days}
            </option>
          ))}
        </select>
      </label>
      {items.map((id, i) => (
        <div className="card stack" key={id}>
          <b>Позиция {i + 2}</b>
          <input type="url" name="item_url" placeholder="Ссылка HTTPS" required />
          <input name="item_variant" placeholder="Артикул, размер, цвет" />
          <div className="inline-form">
            <label className="field">
              Цена
              <input type="number" step=".01" min=".01" name="item_price" required />
            </label>
            <label className="field">
              Штук
              <input type="number" name="item_qty" defaultValue="1" min="1" required />
            </label>
          </div>
          <select name="item_currency">
            <option>CNY</option>
            <option>RUB</option>
          </select>
          <select name="item_category">
            <option value="">Выберите категорию</option>
            {choices.categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <input type="number" min="0" step=".001" name="item_weight" placeholder="Вес позиции, кг" />
          <button type="button" className="btn" onClick={() => change(items.filter((x) => x !== id))}>
            Убрать позицию
          </button>
        </div>
      ))}
      <button type="button" className="btn" onClick={() => change([...items, Date.now()])}>
        Добавить позицию
      </button>
      <div className="card fee-choice">
        <h3>Стоимость заказа без подписки</h3>
        <div className="fee-line">
          <span>Товары</span>
          <b>{result ? money(result.goods) : '—'}</b>
        </div>
        <div className="fee-line">
          <span>Комиссия за выкуп</span>
          <b>{result && !result.unknown ? money(result.standardFee) : '—'}</b>
        </div>
        <div className="fee-line">
          <span>Страховой сбор · {choices.insurance}%</span>
          <b>{result ? money(result.standardInsurance) : '—'}</b>
        </div>
        <div className="fee-line">
          <span>Доставка</span>
          <b>{standard?.delivery == null ? 'Уточняется' : money(standard.delivery)}</b>
        </div>
        {availableServices.map((s) => {
          const line = result?.lines.find((l) => l.id === s.id);
          return (
            <label key={s.id} className="fee-line">
              <input name="optional_service" value={s.id} type="checkbox" />
              <span>
                {s.name}
                {s.included?.length > 0 && <small>Входит в {[...new Set([...s.included, ...(s.included.includes('PLUS') ? ['BLACK'] : [])])].join(', ')}</small>}
              </span>
              <b>
                {line && !(standard?.delivery == null && ['per_kg', 'percent_delivery'].includes(s.calc_type))
                  ? money(line.amount)
                  : serviceValueLabel(s)}
              </b>
            </label>
          );
        })}
        {standard?.delivery!=null&&result&&<div className="fee-line"><span>Товары и доставка без сборов</span><b>{money(round2(result.goods+standard.delivery))}</b></div>}
        <div className="fee-line fee-total">
          <span>Итого</span>
          <b>{standard && !result?.unknown ? money(standard.total) : '—'}</b>
        </div>
        <p className="xs muted">
          Комиссия и страховой сбор включены автоматически. Скидки по подписке показаны ниже.
        </p>
        {availableServices.length > 0 && (
          <p className="xs muted">Услуги рассчитаны на одну коробку. Оплата вместе с доставкой после взвешивания.</p>
        )}
      </div>
      <div aria-live="polite" className="stack">
        {!result || result.unknown ? (
          <p className="card small">
            {busy
              ? 'Пересчитываем…'
              : result?.unknown
                ? 'Для комиссии нужен вес'
                : result === null
                  ? 'Проверьте цену, количество и вес'
                  : 'Введите цену, чтобы увидеть экономию'}
          </p>
        ) : (
          <>
            <div className="card">
              <div className="row between">
                <b>Кэшбэк · {choices.active ? 'X ' + choices.active : 'Без подписки'}</b>
                <b style={{ color: 'var(--accent)' }}>{money(product(result.goods, rate, 0.01))} · {rate}%</b>
              </div>
              <p className="xs muted mt">Ставка фиксируется при оплате. Кэшбэк за товары поступит на баланс после приёмки на складе.</p>
            </div>
            {activeOffer && (
              <div className="card">
                <div className="row between"><b>Ваш заказ с X {activeOffer.code}</b><b>{money(activeOffer.total)}</b></div>
                <p className="small mt">Экономия на комиссии и страховке {money(activeOffer.spent)}</p>
                <p className="xs muted">{activeOffer.remaining === null ? 'Без месячного лимита' : 'После оплаты останется ' + money(activeOffer.remaining)}
                  {activeOffer.reason && ' · ' + activeOffer.reason}</p>
                {activeOffer.k > 0 && <p className="small">Скидка на доставку {money(activeOffer.k)}</p>}
                <p className="xs muted">{activeOffer.delivery === null ? 'Доставка пока не учтена.' : 'С учётом предварительной доставки.'} Доставка оплачивается отдельно после взвешивания.</p>
              </div>
            )}
            {plus && !choices.active && (
              <section className="saving-hero plus-offer">
                <div className="saving-label">
                  <BadgePercent size={21} />X PLUS · {money(choices.plusPrice)} / месяц
                </div>
                {plus.orderSaving > 0 && plus.available && !plus.review ? (
                  <>
                    <p className="plus-before">
                      Без подписки <s>{money(plus.ordinary)}</s>
                    </p>
                    <strong className="saving-value">{money(plus.total)}</strong>
                    <p className="plus-after">Цена заказа с X PLUS</p>
                    <div className="plus-profit">Экономия на заказе {money(plus.orderSaving)}</div>
                  </>
                ) : (
                  <>
                    <div className="saving-totals">
                      <div>
                        <dt>Без подписки</dt>
                        <dd>{money(plus.ordinary)}</dd>
                      </div>
                      <div>
                        <dt>С X PLUS</dt>
                        <dd>{money(plus.total)}</dd>
                      </div>
                    </div>
                    <b>
                      {!plus.available
                        ? 'Доступно после текущей подписки'
                        : plus.review
                          ? 'Стоимость проверит менеджер'
                          : plus.orderSaving < 0
                            ? 'С X PLUS дороже на ' + money(-plus.orderSaving)
                            : 'Одинаковая цена'}
                    </b>
                    {plus.reason && <p className="saving-caption">{plus.reason}</p>}
                  </>
                )}
                <div className="plus-equation">
                  <span>
                    Комиссия <b>{money(plus.fee)}</b>
                  </span>
                  <span>
                    Страховой сбор <b>{money(plus.insurance)}</b>
                  </span>
                  <span>Остаток лимита после заказа <b>{money(plus.remaining)}</b></span>
                  {result.lines.length > 0 && (
                    <span>
                      Допуслуги <b>{money(plus.services)}</b>
                    </span>
                  )}
                  <span>Товары <b>{money(result.goods)}</b></span>
                  <span>Доставка <b>{plus.delivery===null?'Уточняется':money(plus.delivery)}</b></span>
                </div>
                <p className="saving-caption">{plus.charge ? 'Подписка оплачивается отдельно. Плата за месяц не входит в сравнение.' : 'Подписка уже оплачена.'}</p>
                <p className="saving-caption">
                  {plus.delivery === null
                    ? 'Пока без доставки. Укажите вес, чтобы учесть её в расчёте.'
                    : 'Предварительно, с учётом доставки.'}
                </p>
                {!choices.active && (
                  <Link className="btn block" href="/plans?plan=PLUS">
                    Посмотреть X PLUS <ArrowRight size={17} />
                  </Link>
                )}
              </section>
            )}
            {best && best.code !== 'PLUS' && best.orderSaving > 0 && (
              <Link className="btn block" href={'/plans?plan=' + best.code}>
                С X {best.code} · экономия на заказе {money(best.orderSaving)}
              </Link>
            )}
            <div className="card estimate">
              <h3>Цена заказа без платы за подписку</h3>
              <p className="xs muted">
                Товары {money(result.goods)} · курс {choices.rate} ₽/¥
              </p>
              {orders.map((q) => (
                <details className="saving-option" key={q.code}>
                  <summary>
                    <span className="row between">
                      <b>{q.code === 'Обычный' ? 'Без подписки' : 'X ' + q.code}</b>
                      <b>{money(q.total)}</b>
                    </span>
                    {q.code !== 'Обычный' && (
                      <span className={q.orderSaving > 0 && !q.review && q.available ? 'saving-positive' : 'saving-neutral'}>
                        {q.review
                          ? 'Проверка менеджера'
                          : q.orderSaving > 0
                            ? 'Экономия ' + money(q.orderSaving)
                            : q.orderSaving < 0
                              ? 'Дороже на ' + money(-q.orderSaving)
                              : 'Цена не изменится'}
                        {!q.available && ' · после текущего периода'}
                      </span>
                    )}
                    {rateFor(q.code) > 0 && (
                      <p className="small">Кэшбэк {rateFor(q.code)}% · {money(product(result.goods, rateFor(q.code), 0.01))} на баланс</p>
                    )}
                    {q.threshold && (
                      <span className="saving-neutral">
                        Скидки на сборы действуют при стоимости товаров от {money(q.threshold.low)}
                        {q.threshold.high !== null && ' до ' + money(q.threshold.high)} без доставки.
                        {result.goods < q.threshold.low && ' До порога не хватает ' + money(round2(q.threshold.low - result.goods)) + '.'}
                      </span>
                    )}
                  </summary>
                  <div className="small stack">
                    <p>
                      Комиссия {money(q.fee)} · страховой сбор {money(q.insurance)} · скидка на сборы {money(q.spent)}
                    </p>
                    <p>
                      {q.delivery === null ? 'Доставка уточняется' : 'Доставка ' + money(q.delivery)}
                      {q.k > 0 && ' · скидка ' + money(q.k)}
                    </p>
                    {q.code !== 'Обычный' && (
                      <>
                        <p>Допуслуги {money(q.services)}</p>
                        <p>
                          Заказ {money(q.total)} · {q.charge ? 'подключение ' + money(q.charge) : 'подписка оплачена'}
                        </p>
                        <p>
                           {q.remaining === null ? 'Экономия на сборах без лимита' : 'Остаток лимита после заказа ' + money(q.remaining)} {q.reason}
                        </p>
                      </>
                    )}
                  </div>
                </details>
              ))}
              <p className="xs muted">
                Нажмите на тариф для детализации. Доставка оплачивается после взвешивания. Подписки без автопродления.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
