'use client';
import { useEffect, useRef, useState } from 'react';
import { positions } from '@/lib/positions';
import { preview } from '@/app/(app)/benefits';
import { money } from '@/lib/format';
import type { Choices } from './PriceCalculator';

export default function OrderEstimate({ choices }: { choices: Choices }) {
  const [items, change] = useState<number[]>([]);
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
      set(undefined);
      const fd = new FormData(form!);
      const price = Number(fd.get('price_cny'));
      if (price <= 0) return;
      timer = setTimeout(async () => {
        const r = await preview(
          price,
          Number(fd.get('qty')),
          Number(fd.get('weight')),
          fd.get('currency') === 'RUB' ? 'RUB' : 'CNY',
          String(fd.get('category')),
          String(fd.get('tariffId')),
          positions(fd),
        );
        if (seq === version) set(r);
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
  const best = result?.options.filter((q) => q.available && !q.review).sort((a, b) => a.withPlan - b.withPlan)[0];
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
          <option value="">Общая</option>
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
            <option value="">Общая категория</option>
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
      <div aria-live="polite" className="card estimate">
        <b>Предварительно · курс {choices.rate} ₽/¥</b>
        {!result ? (
          <p>{result === null ? 'Проверьте цену, количество и вес' : 'Введите цену для сравнения'}</p>
        ) : result.unknown ? (
          <p>Для комиссии нужен вес</p>
        ) : (
          <>
            <p>
              Товары {money(result.goods)} · {choices.active ? 'Активен X ' + choices.active : 'Без подписки'}
            </p>
            {best && (
              <p>
                Выгоднее всего · {best.code} — {money(best.withPlan)}
              </p>
            )}
            {result.options.map((q) => (
              <div key={q.code} className="mt small">
                <div className="row between">
                  <b>{q.code}</b>
                  <b>{money(q.total)}</b>
                </div>
                <p>
                  Комиссия {money(q.fee)} · страховка {money(q.insurance)} · доплата {money(q.extra)}
                </p>
                <p>
                  {q.delivery === null ? 'Доставка уточняется' : 'Доставка ' + money(q.delivery)}
                  {q.k > 0 ? ' · скидка ' + money(q.k) : ''}
                </p>
                {q.code !== 'Обычный' && (
                  <>
                    <p>
                      Подключение {money(q.charge)} · всего {money(q.withPlan)} · экономия {money(q.saving)}
                    </p>
                    <p>
                      Остаток льгот {money(q.remaining)} {q.reason} {!q.available && '· после текущего периода'}
                    </p>
                  </>
                )}
                {q.review && <b>Нужна проверка менеджера</b>}
              </div>
            ))}
          </>
        )}
        <p className="xs muted">Доставка оплачивается после взвешивания. Выбор подписки — в калькуляторе, без автопродления.</p>
      </div>
    </div>
  );
}
