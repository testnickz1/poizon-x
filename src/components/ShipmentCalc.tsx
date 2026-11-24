'use client';

import { useEffect, useMemo, useState } from 'react';
import Submit from './Submit';
import { matchRules, ruleFee, ruleRange, ruleValueLabel, round2, type Rule } from '@/lib/commission';
import { deliveryCost } from '@/lib/pricing';

const fmt = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);
const toNum = (s: string) => {
  const v = Number(String(s).replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(v) && v > 0 ? v : 0;
};

type Props = {
  action: (fd: FormData) => Promise<void>;
  shipmentId: string;
  rules: Rule[];
  goodsRub: number;
  defaultWeight: number;
  insurancePct: number;
  fallbackFee: number;
  tariff?: { name: string; per_kg: number; min_cost: number } | null; // тариф доставки по способу отправления
  initial: { delivery: number | null; insurance: number | null; commission: number | null; category: string | null; ruleId: string | null };
};

/** Расчёт отправления: доставка + страховка + комиссия. Комиссия подсказывается по виду товара и весу. */
export default function ShipmentCalc({ action, shipmentId, rules, goodsRub, defaultWeight, insurancePct, fallbackFee, tariff = null, initial }: Props) {
  const [weight, setWeight] = useState(defaultWeight ? String(defaultWeight) : '');
  const [category, setCategory] = useState(initial.category ?? '');
  const [ruleId, setRuleId] = useState(initial.ruleId ?? '');
  const [delivery, setDelivery] = useState(initial.delivery != null ? String(initial.delivery) : '');
  const [insurance, setInsurance] = useState(
    initial.insurance != null ? String(initial.insurance) : insurancePct > 0 && goodsRub > 0 ? String(round2((goodsRub * insurancePct) / 100)) : '',
  );
  const [commission, setCommission] = useState(initial.commission != null ? String(initial.commission) : '');
  const [touched, setTouched] = useState(initial.commission != null);
  const [deliveryTouched, setDeliveryTouched] = useState(initial.delivery != null);

  const categories = useMemo(() => Array.from(new Set(rules.map((r) => r.category).filter((c): c is string => !!c))), [rules]);
  const w = toNum(weight);
  const matches = useMemo(() => matchRules(rules, category, w), [rules, category, w]);
  const chosen = useMemo(() => (ruleId ? rules.find((r) => r.id === ruleId) ?? null : matches[0] ?? null), [ruleId, rules, matches]);
  const suggested = useMemo(() => (chosen ? ruleFee(chosen, w, goodsRub) : fallbackFee), [chosen, w, goodsRub, fallbackFee]);

  useEffect(() => {
    if (!touched) setCommission(w > 0 || chosen ? String(suggested) : '');
  }, [suggested, touched, w, chosen]);

  // Доставка по тарифу способа отправления, пока менеджер не ввёл свою сумму
  useEffect(() => {
    if (!deliveryTouched && tariff && w > 0) setDelivery(String(deliveryCost(tariff, w)));
  }, [deliveryTouched, tariff, w]);

  const total = round2(toNum(delivery) + toNum(insurance) + toNum(commission));

  return (
    <form action={action} className="card stack">
      <h3>Расчёт</h3>
      <input type="hidden" name="id" value={shipmentId} />
      <input type="hidden" name="rule_id" value={chosen && Number(commission) === suggested ? chosen.id : ''} />

      <div className="inline-form">
        <label className="field">
          <span>Вес после упаковки, кг</span>
          <input type="number" step="0.001" min="0" name="weight" value={weight} onChange={(e) => setWeight(e.target.value)} required />
        </label>
        <label className="field">
          <span>Вид товара</span>
          <select name="category" value={category} onChange={(e) => { setCategory(e.target.value); setRuleId(''); setTouched(false); }}>
            <option value="">Любой / общий</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>

      <label className="field">
        <span>Правило комиссии</span>
        <select value={ruleId} onChange={(e) => { setRuleId(e.target.value); setTouched(false); }}>
          <option value="">{matches[0] ? `Авто: ${matches[0].name}` : 'Нет подходящего — стандартная комиссия'}</option>
          {matches.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} · {ruleRange(r)} · {ruleValueLabel(r)}
            </option>
          ))}
        </select>
      </label>

      <div className="inline-form">
        <label className="field">
          <span>Доставка, ₽{tariff && !deliveryTouched ? ' (по тарифу)' : ''}</span>
          <input type="number" step="0.01" min="0" name="delivery" value={delivery} onChange={(e) => { setDelivery(e.target.value); setDeliveryTouched(true); }} />
        </label>
        <label className="field">
          <span>Страховка, ₽</span>
          <input type="number" step="0.01" min="0" name="insurance" value={insurance} onChange={(e) => setInsurance(e.target.value)} />
        </label>
        <label className="field">
          <span>Комиссия, ₽</span>
          <input type="number" step="0.01" min="0" name="commission" value={commission} onChange={(e) => { setCommission(e.target.value); setTouched(true); }} />
        </label>
      </div>

      <div className="row between small muted">
        <span>
          {chosen ? `По правилу «${chosen.name}»: ${fmt(suggested)} ₽` : `Правила не подошли, стандартная комиссия: ${fmt(fallbackFee)} ₽`}
          {goodsRub > 0 ? ` · стоимость товара ${fmt(goodsRub)} ₽` : ''}
        </span>
        {touched && (
          <button type="button" className="btn sm" onClick={() => setTouched(false)}>
            Подставить по правилу
          </button>
        )}
      </div>

      <div className="row between">
        <span className="muted">Итого к оплате клиентом</span>
        <b className="estimate-sum">{fmt(total)} ₽</b>
      </div>
      <Submit>Рассчитать и уведомить</Submit>
    </form>
  );
}