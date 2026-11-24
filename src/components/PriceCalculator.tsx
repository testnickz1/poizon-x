'use client';

import { useMemo, useState } from 'react';
import { estimate, deliveryCost, type EstimateConfig } from '@/lib/pricing';
import { uniqueCategories } from '@/lib/commission';

const fmt = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(n);
const fmt2 = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);
const toNum = (s: string) => {
  const v = Number(String(s).replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(v) && v > 0 ? v : 0;
};

/** Калькулятор полной стоимости: товар + комиссия + страховка + доставка. Все цифры берутся из настроек админки. */
export default function PriceCalculator({ config }: { config: EstimateConfig }) {
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('1');
  const [weight, setWeight] = useState('');
  const [category, setCategory] = useState('');
  const [tariffId, setTariffId] = useState(config.tariffs[0]?.id ?? '');

  const categories = useMemo(() => uniqueCategories(config.rules), [config.rules]);

  const p = toNum(price);
  const q = Math.max(1, Math.floor(toNum(qty)) || 1);
  const w = toNum(weight);
  const e = useMemo(() => estimate({ priceCny: p, qty: q, weightKg: w, category, tariffId }, config), [p, q, w, category, tariffId, config]);
  const tariff = config.tariffs.find((t) => t.id === tariffId);

  return (
    <div className="stack">
      <div className="card stack">
        <div className="inline-form">
          <label className="field">
            <span>Стоимость за 1 шт., ¥ *</span>
            <input type="number" min="0" step="0.01" inputMode="decimal" value={price} onChange={(ev) => setPrice(ev.target.value)} placeholder="Например: 299" />
          </label>
          <label className="field">
            <span>Количество</span>
            <input type="number" min="1" step="1" inputMode="numeric" value={qty} onChange={(ev) => setQty(ev.target.value)} />
          </label>
        </div>
        <div className="inline-form">
          <label className="field">
            <span>Общий вес, кг</span>
            <input type="number" min="0" step="0.01" inputMode="decimal" value={weight} onChange={(ev) => setWeight(ev.target.value)} placeholder="Например: 1.5" />
          </label>
          <label className="field">
            <span>Вид товара</span>
            <select value={category} onChange={(ev) => setCategory(ev.target.value)}>
              <option value="">Другое / общий</option>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        {config.tariffs.length > 0 && (
          <label className="field">
            <span>Способ доставки в РФ</span>
            <select value={tariffId} onChange={(ev) => setTariffId(ev.target.value)}>
              <option value="">Без доставки</option>
              {config.tariffs.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {fmt2(t.per_kg)} ₽/кг
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="card calc-result" aria-live="polite">
        {p > 0 ? (
          <>
            <div className="kv"><span>Товар: ¥{fmt2(p)} × {q} × курс {fmt2(config.rate)}</span><span>{fmt(e.goods)} ₽</span></div>
            <div className="kv">
              <span>Комиссия{e.commissionRule ? ` («${e.commissionRule}»)` : ' (стандартная)'}</span>
              <span>{fmt(e.commission)} ₽</span>
            </div>
            {config.insurancePct > 0 && (
              <div className="kv"><span>Страховка {fmt2(config.insurancePct)}%</span><span>{fmt(e.insurance)} ₽</span></div>
            )}
            {config.tariffs.length > 0 && (
              <div className="kv">
                <span>Доставка{e.tariffName ? ` (${e.tariffName})` : ''}</span>
                <span>{tariff ? (w > 0 ? `${fmt(e.delivery)} ₽` : 'укажите вес') : '—'}</span>
              </div>
            )}
            <div className="row between" style={{ marginTop: 8, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
              <b>Итого</b>
              <b className="estimate-sum">≈ {fmt(e.total)} ₽</b>
            </div>
            {tariff && w > 0 && deliveryCost(tariff, w) > Number(tariff.per_kg) * w && (
              <p className="xs muted" style={{ marginTop: 6 }}>Применён минимум за доставку {fmt(Number(tariff.min_cost))} ₽.</p>
            )}
          </>
        ) : (
          <p className="small muted">Введите стоимость товара в юанях, чтобы увидеть расчёт.</p>
        )}
        {p > 0 && w <= 0 && (config.tariffs.length > 0 || e.commissionPerKg) && (
          <p className="xs muted" style={{ marginTop: 6 }}>
            Вес не указан, поэтому в расчёте нет: {[e.commissionPerKg ? 'комиссии за килограмм' : '', config.tariffs.length > 0 ? 'доставки' : ''].filter(Boolean).join(' и ')}.
            Укажите вес для точного расчёта.
          </p>
        )}
        <p className="xs muted" style={{ marginTop: 6 }}>Расчёт примерный. Точную сумму подтвердит менеджер: вес уточняется при взвешивании на складе.</p>
      </div>
    </div>
  );
}
