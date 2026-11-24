// Виды комиссии: правила по виду товара и весу. Чистая логика без обращений к БД (используется и на клиенте).
export type FeeType = 'fixed' | 'percent' | 'per_kg';

export type Rule = {
  id: string;
  name: string;
  category: string | null; // null — подходит любому виду товара
  min_kg: number;
  max_kg: number | null; // null — без верхней границы
  fee_type: FeeType;
  value: number;
  active?: boolean;
  sort?: number;
};

export const FEE_TYPES: { key: FeeType; label: string }[] = [
  { key: 'fixed', label: 'Фиксированная, ₽' },
  { key: 'percent', label: '% от стоимости товара' },
  { key: 'per_kg', label: '₽ за 1 кг' },
];

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Подходящие правила, лучшее первым: сначала с совпавшим видом товара, затем с большей нижней границей веса. */
export function matchRules(rules: Rule[], category: string, weight: number): Rule[] {
  return rules
    .filter((r) => r.active !== false)
    .filter((r) => r.category == null || r.category === '' || (category !== '' && r.category === category))
    .filter((r) => weight >= Number(r.min_kg) && (r.max_kg == null || weight < Number(r.max_kg)))
    .sort((a, b) => {
      const ac = a.category ? 1 : 0;
      const bc = b.category ? 1 : 0;
      if (ac !== bc) return bc - ac;
      return Number(b.min_kg) - Number(a.min_kg);
    });
}

/** Сумма комиссии по правилу. goodsRub — стоимость товара в рублях (для процентных правил). */
export function ruleFee(rule: Rule, weight: number, goodsRub: number): number {
  const v = Number(rule.value);
  if (rule.fee_type === 'percent') return round2((goodsRub * v) / 100);
  if (rule.fee_type === 'per_kg') return round2(v * weight);
  return round2(v);
}

export function ruleRange(r: Pick<Rule, 'min_kg' | 'max_kg'>): string {
  const min = Number(r.min_kg);
  return r.max_kg == null ? `от ${min} кг` : `${min}–${Number(r.max_kg)} кг`;
}

export function ruleValueLabel(r: Pick<Rule, 'fee_type' | 'value'>): string {
  const v = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(r.value));
  return r.fee_type === 'percent' ? `${v}%` : r.fee_type === 'per_kg' ? `${v} ₽/кг` : `${v} ₽`;
}