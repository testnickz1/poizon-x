// Доп. услуги, надбавки и скидки. Чистая логика без обращений к БД (работает и на сервере, и в браузере).
import { round2 } from './commission';

export type ServiceCalc = 'fixed' | 'per_kg' | 'per_place' | 'percent_goods' | 'percent_delivery';
export type SurchargeKind = 'surcharge' | 'discount';
export type SurchargeCalc = 'fixed' | 'percent' | 'per_kg';
export type SurchargeBase = 'delivery' | 'commission' | 'insurance' | 'goods' | 'services' | 'total';
export type LineKind = 'service' | 'surcharge' | 'discount' | 'adjustment';

export const SERVICE_CALC: { key: ServiceCalc; label: string }[] = [
  { key: 'fixed', label: 'Фиксированная, ₽' },
  { key: 'per_kg', label: '₽ за 1 кг' },
  { key: 'per_place', label: '₽ за место (коробку)' },
  { key: 'percent_goods', label: '% от стоимости товара' },
  { key: 'percent_delivery', label: '% от стоимости доставки' },
];

export const SURCHARGE_KINDS: { key: SurchargeKind; label: string }[] = [
  { key: 'surcharge', label: 'Надбавка (+)' },
  { key: 'discount', label: 'Скидка (−)' },
];

export const SURCHARGE_CALC: { key: SurchargeCalc; label: string }[] = [
  { key: 'fixed', label: 'Фиксированная, ₽' },
  { key: 'percent', label: '% от базы' },
  { key: 'per_kg', label: '₽ за 1 кг' },
];

export const SURCHARGE_BASE: { key: SurchargeBase; label: string; short: string }[] = [
  { key: 'total', label: 'Весь итог (доставка + комиссия + страховка + услуги)', short: 'итога' },
  { key: 'delivery', label: 'Доставка', short: 'доставки' },
  { key: 'commission', label: 'Комиссия', short: 'комиссии' },
  { key: 'insurance', label: 'Страховка', short: 'страховки' },
  { key: 'goods', label: 'Стоимость товара', short: 'товара' },
  { key: 'services', label: 'Доп. услуги', short: 'услуг' },
];

export type ExtraService = {
  id: string;
  name: string;
  description: string | null;
  calc_type: ServiceCalc;
  value: number;
  methods: string[]; // виды доставки, где доступна (пусто — везде)
  categories: string[]; // виды товара (пусто — любые)
  client_choice: boolean;
  active?: boolean;
  sort?: number;
};

export type SurchargeRule = {
  id: string;
  name: string;
  kind: SurchargeKind;
  calc_type: SurchargeCalc;
  value: number;
  applies_to: SurchargeBase;
  methods: string[];
  categories: string[];
  min_kg: number;
  max_kg: number | null;
  auto_apply: boolean;
  active?: boolean;
  sort?: number;
};

/** Исходные числа расчёта отправления. */
export type CalcContext = {
  weight: number; // кг
  places: number; // число мест (посылок)
  goodsRub: number;
  delivery: number;
  commission: number;
  insurance: number;
};

export type Line = { kind: LineKind; ref_id: string | null; name: string; amount: number; note?: string | null };

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/** «a, b ,c» → ['a','b','c'] */
export const splitList = (s: string): string[] =>
  Array.from(new Set(s.split(',').map((x) => x.trim()).filter(Boolean)));

const inList = (list: string[], value: string) => list.length === 0 || list.some((x) => norm(x) === norm(value));

export function serviceAvailable(svc: Pick<ExtraService, 'methods' | 'categories' | 'active'>, method: string, category: string): boolean {
  if (svc.active === false) return false;
  return inList(svc.methods, method) && inList(svc.categories, category);
}

/** Количество по умолчанию: для «за место» — число мест, иначе 1. */
export function defaultQty(svc: Pick<ExtraService, 'calc_type'>, ctx: Pick<CalcContext, 'places'>): number {
  return svc.calc_type === 'per_place' ? Math.max(1, ctx.places) : 1;
}

export function serviceAmount(svc: Pick<ExtraService, 'calc_type' | 'value'>, ctx: CalcContext, qty = 1): number {
  const v = Number(svc.value);
  const q = Number.isFinite(qty) && qty > 0 ? qty : 1;
  switch (svc.calc_type) {
    case 'fixed':
    case 'per_place':
      return round2(v * q);
    case 'per_kg':
      return round2(v * ctx.weight);
    case 'percent_goods':
      return round2((ctx.goodsRub * v) / 100);
    case 'percent_delivery':
      return round2((ctx.delivery * v) / 100);
  }
}

export function surchargeApplies(rule: SurchargeRule, method: string, category: string, weight: number): boolean {
  if (rule.active === false) return false;
  if (!inList(rule.methods, method) || !inList(rule.categories, category)) return false;
  if (weight < Number(rule.min_kg || 0)) return false;
  if (rule.max_kg != null && weight > Number(rule.max_kg)) return false;
  return true;
}

function baseOf(base: SurchargeBase, ctx: CalcContext, servicesSum: number): number {
  switch (base) {
    case 'delivery':
      return ctx.delivery;
    case 'commission':
      return ctx.commission;
    case 'insurance':
      return ctx.insurance;
    case 'goods':
      return ctx.goodsRub;
    case 'services':
      return servicesSum;
    case 'total':
      return ctx.delivery + ctx.commission + ctx.insurance + servicesSum;
  }
}

/** Сумма надбавки (со знаком: скидка отрицательная). Все правила считаются от одних и тех же исходных чисел. */
export function surchargeAmount(rule: SurchargeRule, ctx: CalcContext, servicesSum: number): number {
  const v = Number(rule.value);
  const raw =
    rule.calc_type === 'percent'
      ? (baseOf(rule.applies_to, ctx, servicesSum) * v) / 100
      : rule.calc_type === 'per_kg'
        ? v * ctx.weight
        : v;
  const amount = round2(raw);
  return rule.kind === 'discount' ? -amount : amount;
}

const fmt = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(n));

export function serviceValueLabel(s: Pick<ExtraService, 'calc_type' | 'value'>): string {
  const v = fmt(s.value);
  switch (s.calc_type) {
    case 'fixed':
      return `${v} ₽`;
    case 'per_kg':
      return `${v} ₽/кг`;
    case 'per_place':
      return `${v} ₽ за место`;
    case 'percent_goods':
      return `${v}% от товара`;
    case 'percent_delivery':
      return `${v}% от доставки`;
  }
}

export function surchargeValueLabel(r: Pick<SurchargeRule, 'kind' | 'calc_type' | 'value' | 'applies_to'>): string {
  const sign = r.kind === 'discount' ? '−' : '+';
  const v = fmt(r.value);
  if (r.calc_type === 'percent') {
    const short = SURCHARGE_BASE.find((b) => b.key === r.applies_to)?.short ?? '';
    return `${sign}${v}% от ${short}`;
  }
  return r.calc_type === 'per_kg' ? `${sign}${v} ₽/кг` : `${sign}${v} ₽`;
}

export const sumLines = (lines: Pick<Line, 'amount'>[]): number => round2(lines.reduce((a, l) => a + Number(l.amount || 0), 0));

/** Строки сохраняем только валидные: конечные суммы, название, разумные пределы. */
export function sanitizeLines(raw: unknown): Line[] {
  if (!Array.isArray(raw)) return [];
  const kinds: LineKind[] = ['service', 'surcharge', 'discount', 'adjustment'];
  const out: Line[] = [];
  for (const x of raw.slice(0, 60)) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    const kind = kinds.includes(o.kind as LineKind) ? (o.kind as LineKind) : null;
    const name = String(o.name ?? '').trim().slice(0, 200);
    const amount = Number(o.amount);
    if (!kind || !name || !Number.isFinite(amount) || Math.abs(amount) > 10_000_000) continue;
    const ref = typeof o.ref_id === 'string' && /^[0-9a-f-]{36}$/i.test(o.ref_id) ? o.ref_id : null;
    const note = o.note == null ? null : String(o.note).trim().slice(0, 300) || null;
    out.push({ kind, ref_id: ref, name, amount: round2(amount), note });
  }
  return out;
}
