'use client';
import { useState, useRef, useEffect } from 'react';
import { ruleFee, round2 } from '@/lib/commission';
import { money } from '@/lib/format';
import { compare } from './actions';
export function RulePreview() {
  const ref = useRef<HTMLDetailsElement>(null);
  const [fee, set] = useState('');
  useEffect(() => {
    const form = ref.current!.closest('form')!;
    function refresh() {
      const f = new FormData(form);
      try {
        set(
          money(
            ruleFee(
              {
                id: '',
                name: '',
                category: null,
                minimum: Number(f.get('minimum')),
                unit: f.get('unit') as 'item',
                value: Number(f.get('value')),
                fee_type: f.get('fee_type') as 'fixed',
              },
              Number(f.get('kg')),
              Number(f.get('goods')),
              Number(f.get('count')),
            ),
          ),
        );
      } catch {
        set('Проверьте ввод');
      }
    }
    refresh();
    form.addEventListener('input', refresh);
    return () => form.removeEventListener('input', refresh);
  }, []);
  return (
    <details ref={ref}>
      <summary>Предпросмотр комиссии · {fee}</summary>
      <div className="inline-form">
        {[
          ['goods', 'Сумма, ₽'],
          ['kg', 'Вес, кг'],
          ['count', 'Штук'],
        ].map(([key, title]) => (
          <label className="field" key={key}>
            {title}
            <input type="number" step="any" name={key} defaultValue={key === 'count' ? 1 : undefined} />
          </label>
        ))}
      </div>
    </details>
  );
}
export function Preview() {
  const [r, set] = useState<Awaited<ReturnType<typeof compare>>>();
  return (
    <div className="stack">
      <button type="button" className="btn" onClick={async (e) => set(await compare(new FormData(e.currentTarget.form!)))}>
        Сравнить до сохранения
      </button>
      {r === null
        ? 'Уточните цену и вес'
        : r && (
            <>
              <p>Целевой остаток для модели {money(r.target)} · в счёт не входит</p>
              {r.options.map((x) => (
                <div key={x.code}>
                  <b>
                    {x.code} · {money(x.total)}
                  </b>{' '}
                  · с подключением {money(x.withPlan)} · сборы {money(x.fees)} · экономия на сборах {money(x.spent)} ·{' '}
                  {x.delivery === null ? 'Доставка уточняется' : money(x.delivery)} {x.review && '· проверка маржи'}
                </div>
              ))}
            </>
          )}
    </div>
  );
}
export function Reserve() {
  const [result, set] = useState('');
  return (
    <button
      className="btn"
      type="button"
      onClick={(e) => {
        const f = new FormData(e.currentTarget.form!);
        set(money(0.9 * Number(f.get('price')) - 1.1 * Number(f.get('reserve'))));
      }}
    >
      После резерва, до расходов на заказы · {result || 'рассчитать'}
    </button>
  );
}
export function SettingsPreview() {
  const [s, set] = useState('');
  return (
    <div>
      <button
        type="button"
        className="btn"
        onClick={(e) => {
          const f = new FormData(e.currentTarget.form!);
          const price = Number(f.get('trial')),
            goods = round2(price * Number(f.get('cny_rate')));
          if (!goods || goods < 0) return set('Укажите цену в юанях');
          const fees = Number(f.get('service_fee')) + round2((goods * Number(f.get('px_insurance'))) / 100);
          set('Товар ' + money(goods) + ' · сборы ' + money(fees) + ' · выкуп без специальных правил ' + money(goods + fees));
        }}
      >
        Проверить настройки
      </button>
      <p>{s}</p>
    </div>
  );
}
