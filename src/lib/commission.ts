// Виды комиссии: правила по виду товара и весу. Чистая логика без обращений к БД (используется и на клиенте).
export type FeeType = 'fixed' | 'percent' | 'per_kg';

export type Rule = {
  id: string;
  name: string;
  category: string | null; // null — подходит любому виду товара
  // Устарело: вес больше не влияет на комиссию (колонки остаются в БД, но не используются)
  min_kg?: number;
  max_kg?: number | null;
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

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/** Виды товара из правил без повторов (регистр не важен: «Обувь» и «обувь» — один вид). */
export function uniqueCategories(rules: Rule[]): string[] {
  const seen = new Map<string, string>();
  for (const r of rules) {
    const key = norm(r.category);
    if (key && !seen.has(key)) seen.set(key, (r.category ?? '').trim());
  }
  return Array.from(seen.values());
}

/** Подходящие правила по виду товара, лучшее первым: правило с совпавшим видом важнее общего (без вида). Диапазонов веса нет. */
export function matchRules(rules: Rule[], category: string): Rule[] {
  return rules
    .filter((r) => r.active !== false)
    .filter((r) => !norm(r.category) || (norm(category) !== '' && norm(r.category) === norm(category)))
    .sort((a, b) => (b.category ? 1 : 0) - (a.category ? 1 : 0) || (a.sort ?? 0) - (b.sort ?? 0));
}

/** Сумма комиссии по правилу. goodsRub — стоимость товара в рублях (для процентных правил). */
export function ruleFee(rule: Rule, weight: number, goodsRub: number): number {
  const v = Number(rule.value);
  if (rule.fee_type === 'percent') return round2((goodsRub * v) / 100);
  if (rule.fee_type === 'per_kg') return round2(v * weight);
  return round2(v);
}

export function ruleValueLabel(r: Pick<Rule, 'fee_type' | 'value'>): string {
  const v = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(r.value));
  return r.fee_type === 'percent' ? `${v}%` : r.fee_type === 'per_kg' ? `${v} ₽/кг` : `${v} ₽`;
}