export type Tier = { name: string; from: number; pct: number };

export const TIERS: Tier[] = [
  { name: 'Базовый', from: 0, pct: 0 },
  { name: 'Бронзовый', from: 30, pct: 1 },
  { name: 'Серебряный', from: 100, pct: 2 },
  { name: 'Золотой', from: 300, pct: 3 },
];

export function tierOf(kg: number) {
  const w = Number(kg) || 0;
  let idx = 0;
  TIERS.forEach((t, i) => {
    if (w >= t.from) idx = i;
  });
  const tier = TIERS[idx];
  const next = TIERS[idx + 1] ?? null;
  const progress = next ? Math.min(100, Math.max(0, ((w - tier.from) / (next.from - tier.from)) * 100)) : 100;
  return { tier, next, progress, index: idx };
}
