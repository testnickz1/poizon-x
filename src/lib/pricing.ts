// Расчёт полной стоимости товара: товар + комиссия + страховка + доставка.
// Чистая логика без БД: используется в калькуляторе клиента (браузер) и подсказках менеджера.
import { matchRules, ruleFee, round2, type Rule } from './commission';

export type Tariff = { id: string; name: string; per_kg: number; min_cost: number };

export type EstimateConfig = {
  rate: number; // курс юаня, ₽
  fallbackFee: number; // стандартная комиссия, если правило не подошло, ₽
  insurancePct: number; // страховка, % от стоимости товара
  rules: Rule[];
  tariffs: Tariff[];
};

export type EstimateInput = {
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
  insurance: number;
  delivery: number;
  total: number;
  tariffName: string | null;
};

/** Доставка по тарифу: ₽ за кг, но не меньше минимальной стоимости. */
export function deliveryCost(t: Pick<Tariff, 'per_kg' | 'min_cost'> | undefined | null, weightKg: number): number {
  if (!t || !(weightKg > 0)) return 0;
  return round2(Math.max(Number(t.min_cost), Number(t.per_kg) * weightKg));
}

export function estimate(i: EstimateInput, c: EstimateConfig): Estimate {
  const goods = round2(i.priceCny * i.qty * c.rate);
  const insurance = round2((goods * c.insurancePct) / 100);
  const rule = i.weightKg > 0 ? matchRules(c.rules, i.category, i.weightKg)[0] ?? null : null;
  const commission = rule ? ruleFee(rule, i.weightKg, goods) : round2(c.fallbackFee);
  const tariff = c.tariffs.find((t) => t.id === i.tariffId) ?? null;
  const delivery = deliveryCost(tariff, i.weightKg);
  return {
    goods,
    commission,
    commissionRule: rule ? rule.name : null,
    insurance,
    delivery,
    total: round2(goods + commission + insurance + delivery),
    tariffName: tariff ? tariff.name : null,
  };
}
