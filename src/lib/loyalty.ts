import { db } from './db';

/** Уровень лояльности: порог в рублях (сумма выкупленных товаров) и процент кешбэка от стоимости товара. */
export type Tier = { name: string; from: number; pct: number };

/** Запасные уровни, если таблица в базе пуста или недоступна. Реальные настраиваются в админке. */
export const DEFAULT_TIERS: Tier[] = [
  { name: 'Старт', from: 0, pct: 0 },
  { name: 'Комфорт', from: 30000, pct: 1 },
  { name: 'Премиум', from: 100000, pct: 2 },
  { name: 'Эксперт', from: 300000, pct: 3 },
  { name: 'Легенда', from: 1000000, pct: 5 },
];

/** Активные уровни из админки по возрастанию порога. */
export async function loadTiers(): Promise<Tier[]> {
  const { data } = await db().from('loyalty_tiers').select('name,from_rub,pct').eq('active', true).order('from_rub');
  const tiers = (data ?? []).map((t) => ({ name: t.name, from: Number(t.from_rub), pct: Number(t.pct) }));
  return tiers.length > 0 ? tiers : DEFAULT_TIERS;
}

/** Уровень клиента по сумме выкупленных товаров (₽). */
export function tierOf(spentRub: number, tiers: Tier[] = DEFAULT_TIERS) {
  const list = [...tiers].sort((a, b) => a.from - b.from);
  const s = Math.max(0, Number(spentRub) || 0);
  // Ниже первого порога (например, админ убрал уровень с нулём): отдельный «нулевой» уровень без кешбэка
  if (list.length === 0 || s < list[0].from) {
    const base: Tier = { name: 'Без уровня', from: 0, pct: 0 };
    const next = list[0] ?? null;
    const progress = next && next.from > 0 ? Math.min(100, Math.max(0, (s / next.from) * 100)) : 0;
    return { tier: base, next, progress, index: -1, tiers: list };
  }
  let idx = 0;
  list.forEach((t, i) => {
    if (s >= t.from) idx = i;
  });
  const tier = list[idx];
  const next = list[idx + 1] ?? null;
  const span = next ? next.from - tier.from : 0;
  const progress = next && span > 0 ? Math.min(100, Math.max(0, ((s - tier.from) / span) * 100)) : 100;
  return { tier, next, progress, index: idx, tiers: list };
}
