import { amount, product, round2 } from './moneyMath';
export type Plan = {
  code: 'LITE' | 'PLUS' | 'BLACK';
  price: number;
  low: number;
  high: number | null;
  budget: number;
  reserve: number;
  cap: number;
  features: string;
  cashback_pct: number;
  version: number;
};
export type Period = { id: string; plan: Plan; remaining: number; used: number; ends_at: string };
export type Terms = {
  goods: number;
  commission: number;
  insurance: number;
  delivery: number | null;
  handling: number;
  covered: boolean;
  factor: number;
  minMargin: number;
  actualMargin?: number;
  extras?: number;
  discount?: number;
};
export function shippingDiscount(d: number, balance: number, used: number, plan: Plan) {
  return plan.code === 'BLACK' ? Math.min(product(amount(d), 0.1), Math.max(0, round2(plan.cap - used)), amount(balance)) : 0;
}
export function quote(t: Terms, p?: Plan, period?: Period) {
  const { goods: v, commission: c, insurance: i, handling: h, delivery: d, factor } = t;
  const extras = t.extras ?? 0,
    discount = t.discount ?? 0;
  [v, c, i, h, d ?? 0, extras, discount, t.minMargin].forEach(amount);
  if (!v || factor < 1 || factor > 10 || !Number.isFinite(factor)) throw Error('Проверьте цену и коэффициент');
  const paid = !!p && period?.plan.code === p.code;
  if (p && paid) p = period!.plan;
  const eligible = !!p && v >= p.low && (p.high === null || v <= p.high);
  const balance = amount(paid ? period!.remaining : (p?.budget ?? 0)),
    used = amount(paid ? period!.used : 0);
  const base = round2(c + i),
    x = round2(h + product(v, 0.01));
  const lite = p?.code === 'LITE';
  const fee = !eligible ? c : lite ? product(c, 0.6) : 0;
  const insurance = !eligible ? i : lite ? product(i, 0.75) : 0;
  const a = round2(fee + insurance);
  // integer kopecks, factor in hundredths. Round the excess UP to a whole ruble.
  const minimum = eligible ? Math.ceil((Math.max(0, Math.round((x - balance) * 100)) * Math.round(factor * 100)) / 10000) : 0;
  const fees = Math.max(a, minimum);
  const left = eligible ? Math.max(0, round2(balance - x)) : balance;
  const k = eligible ? shippingDiscount(d ?? 0, left, used, p!) : 0;
  const charge = paid ? 0 : (p?.price ?? 0);
  const total = amount(round2(v + fees + (d ?? 0) - k + extras - discount));
  const ordinary = round2(v + base + (d ?? 0) + extras - discount);
  const reasons: string[] = [];
  if (!t.covered) reasons.push('Нет подтверждения покрытия на полную стоимость');
  if (Math.round(base * 100) * 9 < Math.round(x * 100) * 11) reasons.push('Обычные сборы не покрывают расходы с запасом');
  if (fees > base) reasons.push('Доплата превышает обычные сборы');
  if (t.actualMargin !== undefined && (!Number.isFinite(t.actualMargin) || t.actualMargin < t.minMargin))
    reasons.push('Маржа ниже минимума');
  return {
    code: p?.code ?? 'Обычный',
    eligible,
    fee,
    insurance,
    fees,
    extra: round2(fees - a),
    delivery: d === null ? null : round2(d - k),
    k,
    remaining: round2(left - k),
    used: round2(used + k),
    charge,
    total,
    ordinary,
    withPlan: round2(total + charge),
    saving: round2(ordinary - total - charge),
    reason: p && !eligible ? 'Вне диапазона тарифа' : '',
    review: reasons,
    x,
    spent: round2(balance - left + k),
  };
}
export function margin(plan: Plan, fees: number, cost: number, k: number, other = 0, net = 0) {
  return round2(product(plan.price + fees, 0.9) - product(cost + plan.reserve + k, 1.1) - amount(other) + net);
}
export function target(v: number) {
  return [250, 400, 700, 1000, 1800, 3500][[2000, 5000, 10000, 20000, 50000, 100000].findIndex((x) => v <= x)] ?? product(v, 0.05);
}
