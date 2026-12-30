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
  minMargin: number;
  actualMargin?: number;
  extras?: number;
  discount?: number;
};
export function includedFor(included: string[] | null | undefined, code?: string) {
  return !!code && !!included && (included.includes(code) || (code === 'BLACK' && included.includes('PLUS')));
}

export function shippingDiscount(delivery: number, used: number, plan: Plan) {
  if (plan.code !== 'BLACK') return 0;
  const left = Math.max(0, round2(plan.cap - amount(used)));
  return Math.min(product(amount(delivery), 0.1), left);
}

// Round each discount to kopecks, then split a partial discount proportionally.
export function quote(t: Terms, p?: Plan, period?: Period) {
  const { goods, commission, insurance: standardInsurance, handling, delivery } = t;
  const extras = t.extras ?? 0, discount = t.discount ?? 0;
  [goods, commission, standardInsurance, handling, delivery ?? 0, extras, discount, t.minMargin].forEach(amount);
  if (!goods) throw Error('Проверьте цену');
  const current = period && period.plan.code === p?.code ? period : undefined;
  const plan = current?.plan ?? p;
  const unlimited = plan?.code === 'BLACK';
  const eligible = unlimited || (!!plan && goods >= plan.low && (plan.high === null || goods <= plan.high));
  const balance = amount(current?.remaining ?? plan?.budget ?? 0);
  const used = amount(current?.used ?? 0);
  const rate = !eligible ? 0 : plan?.code === 'LITE' ? 0.5 : 1;
  const feeDiscount = product(commission, rate);
  const insuranceDiscount = product(standardInsurance, rate);
  const potential = round2(feeDiscount + insuranceDiscount);
  const spent = unlimited ? potential : Math.min(balance, potential);
  const partial = spent < potential;
  const fromFee = partial ? Math.min(feeDiscount, round2(spent * feeDiscount / potential)) : feeDiscount;
  const fee = round2(commission - fromFee);
  const insurance = round2(standardInsurance - round2(spent - fromFee));
  const fees = round2(fee + insurance);
  const k = plan ? shippingDiscount(delivery ?? 0, used, plan) : 0;
  const charge = current ? 0 : (plan?.price ?? 0);
  const total = amount(round2(goods + fees + (delivery ?? 0) - k + extras - discount));
  const base = round2(commission + standardInsurance);
  const ordinary = round2(goods + base + (delivery ?? 0) + extras - discount);
  // Internal expense is only used for reporting and staff review.
  const x = round2(handling + product(goods, 0.01));
  const review: string[] = [];
  if (!t.covered) review.push('Нет подтверждения покрытия на полную стоимость');
  if (Math.round(base * 100) * 9 < Math.round(x * 100) * 11) review.push('Обычные сборы не покрывают расходы с запасом');
  if (t.actualMargin !== undefined && (!Number.isFinite(t.actualMargin) || t.actualMargin < t.minMargin))
    review.push('Маржа ниже минимума');
  return {
    code: plan?.code ?? 'Обычный', eligible, fee, insurance, fees, extra: 0,
    delivery: delivery === null ? null : round2(delivery - k), k,
    remaining: unlimited ? null : round2(balance - spent),
    used: round2(used + k), charge, total, ordinary,
    withPlan: round2(total + charge), saving: round2(ordinary - total - charge),
    reason: plan && !eligible ? 'Вне диапазона тарифа' : partial
      ? (spent ? 'Применён остаток лимита' : 'Лимит экономии исчерпан') : '',
    review, x, spent,
  };
}
export function margin(plan: Plan, fees: number, cost: number, k: number, other = 0, net = 0) {
  return round2(product(plan.price + fees, 0.9) - product(cost + plan.reserve + k, 1.1) - amount(other) + net);
}
export function target(v: number) {
  return [250, 400, 700, 1000, 1800, 3500][[2000, 5000, 10000, 20000, 50000, 100000].findIndex((x) => v <= x)] ?? product(v, 0.05);
}
