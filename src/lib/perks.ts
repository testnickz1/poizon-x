// Призы-льготы из кейсов (бесплатная обработка, доставка, страховка, подарок). Чистая логика без БД:
// работает и на сервере (итоговый расчёт), и в браузере (живой предпросмотр чека у менеджера).
import { round2 } from './commission';
import type { Line } from './extras';

/** Строки чека с этим началом названия добавляет только сервер; из формы они не принимаются. */
export const PERK_PREFIX = 'Приз: ';

export type PerkKind = 'free_processing' | 'free_delivery' | 'free_insurance' | 'gift';

export type PerkRow = {
  id: string;
  kind: PerkKind;
  name: string;
  params: { methods?: string[]; max_kg?: number };
  expires_at: string;
};

export const PERK_LABEL: Record<PerkKind, string> = {
  free_processing: 'Бесплатная обработка',
  free_delivery: 'Бесплатная доставка',
  free_insurance: 'Бесплатная страховка',
  gift: 'Подарок к посылке',
};

export const isPerkLine = (l: Pick<Line, 'name' | 'kind'>) =>
  l.name.startsWith(PERK_PREFIX) && (l.kind === 'discount' || l.kind === 'service');

const norm = (s: string) => s.trim().toLowerCase();

/** Подходит ли приз к виду доставки: пустой список видов — любой; иначе название вида содержит одно из слов. */
export function perkMatchesMethod(perk: Pick<PerkRow, 'params'>, method: string): boolean {
  const list = (perk.params?.methods ?? []).map(norm).filter(Boolean);
  if (list.length === 0) return true;
  const m = norm(method);
  return list.some((w) => m.includes(w));
}

export type PerkCtx = { weight: number; delivery: number; commission: number; insurance: number };

/**
 * Строки чека по призам. Каждый вид приза применяется к одному отправлению один раз (сначала те, что сгорают раньше).
 * Приз не расходуется, если скидка по нему нулевая (например, страховка 0 ₽) или итог ушёл бы ниже 1 ₽.
 * runningTotal — итог до призов (доставка + страховка + комиссия + услуги и надбавки).
 */
export function perkLinesFor(perks: PerkRow[], ctx: PerkCtx, method: string, runningTotal: number): { lines: Line[]; ids: string[] } {
  const lines: Line[] = [];
  const ids: string[] = [];
  const usedKinds = new Set<PerkKind>();
  let total = runningTotal;
  const ordered = [...perks].sort((a, b) => a.expires_at.localeCompare(b.expires_at));

  for (const p of ordered) {
    if (usedKinds.has(p.kind)) continue;
    let amount = 0;
    let note: string | null = null;

    if (p.kind === 'free_processing') {
      amount = -round2(ctx.commission);
    } else if (p.kind === 'free_insurance') {
      amount = -round2(ctx.insurance);
    } else if (p.kind === 'free_delivery') {
      if (!perkMatchesMethod(p, method)) continue;
      const max = Number(p.params?.max_kg ?? 0);
      if (max > 0 && ctx.weight > max) {
        amount = -round2((ctx.delivery * max) / ctx.weight);
        note = `бесплатно первые ${max} кг из ${ctx.weight}`;
      } else {
        amount = -round2(ctx.delivery);
      }
    } else if (p.kind === 'gift') {
      lines.push({ kind: 'service', ref_id: p.id, name: PERK_PREFIX + p.name, amount: 0, note: 'Положить подарок в посылку' });
      ids.push(p.id);
      usedKinds.add(p.kind);
      continue;
    }

    if (!(amount < 0)) continue; // нечего списывать: приз остаётся у клиента
    if (total + amount < 1) continue; // итог не должен уходить в ноль
    lines.push({ kind: 'discount', ref_id: p.id, name: PERK_PREFIX + p.name, amount, note });
    ids.push(p.id);
    usedKinds.add(p.kind);
    total = round2(total + amount);
  }
  return { lines, ids };
}
