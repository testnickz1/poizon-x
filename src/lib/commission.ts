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
  minimum?: number;
  unit?: 'order' | 'line' | 'item';
  active?: boolean;
  sort?: number;
};

export const FEE_TYPES: { key: FeeType; label: string }[] = [
  { key: 'fixed', label: 'Фиксированная, ₽' },
  { key: 'percent', label: '% от стоимости товара' },
  { key: 'per_kg', label: '₽ за 1 кг' },
];

import { product, round2, amount } from './moneyMath';
export { round2 };

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

// Категории доступны и без индивидуальной комиссии. Для них применяется общее правило.
const productCategories = [
  'Одежда', 'Обувь', 'Аксессуары', 'Кроссовки', 'Верхняя одежда', 'Спортивная одежда',
  'Детская одежда', 'Детская обувь', 'Сумки и рюкзаки', 'Головные уборы', 'Очки',
  'Часы', 'Украшения', 'Косметика и уход', 'Электроника', 'Аксессуары для электроники',
  'Бытовая техника', 'Товары для дома', 'Спорт и отдых', 'Детские товары', 'Игрушки',
  'Коллекционные товары', 'Книги и канцелярия', 'Хобби и творчество', 'Зоотовары',
  'Автотовары', 'Инструменты', 'Товары для сада', 'Чемоданы и дорожные сумки',
];

export function uniqueCategories(rules: Rule[]): string[] {
  const names = new Map(productCategories.map(name => [norm(name), name]));
  for (const rule of rules) {
    const name = rule.category?.trim();
    if (name && !names.has(norm(name))) names.set(norm(name), name);
  }
  names.delete('другое');
  return [...names.values(), 'Другое'];
}

// Сначала точное правило, затем родительская категория и только потом общий тариф.
const parentCategory: Record<string, string> = {
  'кроссовки': 'обувь', 'детская обувь': 'обувь',
  'верхняя одежда': 'одежда', 'спортивная одежда': 'одежда', 'детская одежда': 'одежда',
  'головные уборы': 'аксессуары', 'сумки и рюкзаки': 'аксессуары', 'очки': 'аксессуары',
};

export function matchRules(rules: Rule[], category: string): Rule[] {
  const key = norm(category);
  const priority = (rule: Rule) => {
    const name = norm(rule.category);
    return !name ? 1 : name === key ? 3 : name === parentCategory[key] ? 2 : 0;
  };
  return rules
    .filter(r => r.active !== false && priority(r) > 0)
    .sort((a, b) => priority(b) - priority(a) || (a.sort ?? 0) - (b.sort ?? 0));
}

/** Сумма комиссии по правилу. goodsRub — стоимость товара в рублях (для процентных правил). */
export function ruleFee(rule: Rule, weight: number, goodsRub: number, qty = 1): number {
  const v = amount(Number(rule.value)),
    n = rule.unit === 'item' ? qty : 1;
  if (!Number.isSafeInteger(n) || n < 1) throw Error('Количество');
  const value =
    rule.fee_type === 'percent' ? product(goodsRub, v, 0.01) : rule.fee_type === 'per_kg' ? product(v, amount(weight)) : product(v, n);
  return Math.max(value, product(amount(Number(rule.minimum ?? 0)), n));
}

export function ruleValueLabel(r: Pick<Rule, 'fee_type' | 'value'>): string {
  const v = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(r.value));
  return r.fee_type === 'percent' ? `${v}%` : r.fee_type === 'per_kg' ? `${v} ₽/кг` : `${v} ₽`;
}
