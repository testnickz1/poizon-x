// Расчёт полной стоимости товара: товар + комиссия + страховка + доставка.
// Чистая логика без БД: используется в калькуляторе клиента (браузер) и подсказках менеджера.
import { matchRules, ruleFee, round2, type Rule } from './commission';

import { product, amount } from './moneyMath';
export type Tariff = { id: string; name: string; per_kg: number; min_cost: number };

export type EstimateConfig = {
  rate: number; // курс юаня, ₽
  fallbackFee: number; // стандартная комиссия, если правило не подошло, ₽
  insurancePct: number; // страховка, % от стоимости товара
  rules: Rule[];
  tariffs: Tariff[];
};

export type EstimateInput = {
  currency?: 'RUB' | 'CNY';
  override?: Rule;
  priceCny: number; // цена за 1 шт., ¥
  qty: number;
  weightKg: number; // общий вес, кг (0 — не указан)
  category: string; // вид товара ('' — общий)
  tariffId: string; // выбранный тариф доставки ('' — без доставки)
};

export type Estimate = {
  goods: number;
  commission: number;
  commissionRule: string | null; // название сработавшего правила; null — стандартная комиссия
  commissionPerKg: boolean; // комиссия считается за килограмм: нужен вес
  insurance: number;
  delivery: number;
  total: number;
  tariffName: string | null;
};

/** Доставка по тарифу: ₽ за кг, но не меньше минимальной стоимости. */
export function deliveryCost(t: Pick<Tariff, 'per_kg' | 'min_cost'> | undefined | null, weightKg: number): number {
  if (!t || !(weightKg > 0)) return 0;
  return round2(Math.max(Number(t.min_cost), product(amount(Number(t.per_kg)), amount(weightKg))));
}

export function estimate(i: EstimateInput, c: EstimateConfig): Estimate {
  if (
    !Number.isSafeInteger(i.qty) ||
    i.qty < 1 ||
    !amount(c.rate) ||
    !amount(i.priceCny) ||
    !amount(product(i.priceCny, i.qty, i.currency === 'RUB' ? 1 : c.rate))
  )
    throw Error('Проверьте цену, курс и количество');
  amount(i.weightKg);
  const goods = product(i.priceCny, i.qty, i.currency === 'RUB' ? 1 : c.rate);
  const insurance = product(goods, amount(c.insurancePct), 0.01);
  // Комиссия зависит только от вида товара; вес нужен для доставки
  const rule = i.override?.active ? i.override : (matchRules(c.rules, i.category)[0] ?? null);
  const commission = rule ? ruleFee(rule, i.weightKg, goods, i.qty) : round2(amount(c.fallbackFee));
  const tariff = c.tariffs.find((t) => t.id === i.tariffId) ?? null;
  const delivery = deliveryCost(tariff, i.weightKg);
  return {
    goods,
    commission,
    commissionRule: rule ? rule.name : null,
    commissionPerKg: rule ? rule.fee_type === 'per_kg' : false,
    insurance,
    delivery,
    total: round2(goods + commission + insurance + delivery),
    tariffName: tariff ? tariff.name : null,
  };
}

// One shipment weight and one charge per order-level rule, regardless of line count.
export type Position = {
  priceCny: number;
  currency: 'RUB' | 'CNY';
  qty: number;
  category: string;
  url: string;
  variant: string;
  weight: number;
};
export function cartEstimate(input: EstimateInput, others: Position[], c: EstimateConfig): Estimate {
  const first = estimate(input, c);
  if (others.some((x) => x.priceCny !== round2(x.priceCny) || !['RUB', 'CNY'].includes(x.currency))) throw Error('Проверьте позиции');
  if (!others.length) return first;
  const lines = [input, ...others.map((row) => ({ ...row, weightKg: row.weight, tariffId: '' }))];
  let goods = 0,
    commission = 0,
    needsWeight = false;
  const groups = new Map<string, { rule?: Rule; value: number }>();
  for (const line of lines) {
    const e = estimate(line, c);
    const r: Rule | undefined = 'override' in line && line.override?.active ? line.override : matchRules(c.rules, line.category)[0];
    goods = amount(round2(goods + e.goods));
    if (!r || !r.unit || r.unit === 'order') {
      const key = r?.id ?? 'fallback';
      groups.set(key, { rule: r, value: round2((groups.get(key)?.value ?? 0) + e.goods) });
    } else {
      if (e.commissionPerKg && !line.weightKg) needsWeight = true;
      commission = round2(commission + e.commission);
    }
  }
  for (const { rule, value } of groups.values()) {
    if (rule?.fee_type === 'per_kg' && !input.weightKg) needsWeight = true;
    commission = round2(commission + (rule ? ruleFee(rule, input.weightKg, value) : c.fallbackFee));
  }
  const insurance = product(goods, c.insurancePct, 0.01);
  return {
    ...first,
    goods,
    commission,
    insurance,
    commissionRule: 'По позициям',
    commissionPerKg: needsWeight,
    total: round2(goods + insurance + commission + first.delivery),
  };
}
