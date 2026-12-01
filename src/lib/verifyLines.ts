// Проверка строк расчёта отправления на сервере: суммы услуг и надбавок пересчитываются по настоящим правилам из базы,
// а не берутся из формы. Чистая логика без БД (поэтому её можно тестировать отдельно).
import { round2 } from './commission';
import { money } from './format';
import {
  serviceAmount,
  serviceAvailable,
  sumLines,
  surchargeAmount,
  surchargeApplies,
  type CalcContext,
  type ExtraService,
  type Line,
  type SurchargeRule,
} from './extras';

const CENT = 0.011; // допуск сравнения сумм (копейки)

export type VerifyArgs = {
  lines: Line[];
  services: ExtraService[];
  rules: SurchargeRule[];
  previous: Line[]; // строки ранее сохранённого расчёта этого отправления
  method: string;
  category: string;
  ctx: CalcContext;
  maxManagerDiscountPct: number | null; // null — ограничения нет (админ)
};

/**
 * Проверка строк расчёта по настоящим правилам из базы: сумму каждой услуги и надбавки пересчитывает сервер, а не верит форме.
 * Свободной остаётся только ручная корректировка (обязателен комментарий, у менеджера есть лимит скидки).
 */
export function verifyLines(a: VerifyArgs): { error: string } | { lines: Line[] } {
  const carried = (l: Line) =>
    a.previous.some((p) => p.kind === l.kind && p.ref_id === l.ref_id && p.name === l.name && Math.abs(Number(p.amount) - l.amount) < 0.005);
  const seen = new Set<string>();
  const services: Line[] = [];
  const rules: Line[] = [];
  const adjustments: Line[] = [];

  for (const l of a.lines) {
    if (l.kind === 'service') {
      if (l.ref_id) {
        if (seen.has('s' + l.ref_id)) return { error: `Услуга «${l.name}» указана дважды` };
        seen.add('s' + l.ref_id);
      }
      const svc = l.ref_id ? a.services.find((s) => s.id === l.ref_id) : undefined;
      if (!svc) {
        // Услуги уже нет в каталоге: разрешено только перенести строку из прошлого расчёта без изменений
        if (!carried(l)) return { error: `Услуга «${l.name}» больше недоступна. Обновите страницу` };
        services.push(l);
        continue;
      }
      if (!serviceAvailable(svc, a.method, a.category)) return { error: `Услуга «${svc.name}» недоступна для этого вида доставки или товара` };
      const v = Number(svc.value);
      let ok: boolean;
      if (svc.calc_type === 'fixed' || svc.calc_type === 'per_place') {
        const qty = v > 0 ? Math.round(l.amount / v) : 0;
        ok = v > 0 ? qty >= 1 && qty <= 999 && Math.abs(round2(v * qty) - l.amount) < CENT : Math.abs(l.amount) < CENT;
      } else {
        ok = Math.abs(serviceAmount(svc, a.ctx) - l.amount) < CENT;
      }
      if (!ok) return { error: `Сумма услуги «${svc.name}» не совпадает с прайсом. Обновите страницу и повторите` };
      services.push({ kind: 'service', ref_id: svc.id, name: svc.name, amount: l.amount, note: l.note ?? null });
    }
  }
  const servicesSum = sumLines(services);

  for (const l of a.lines) {
    if (l.kind !== 'surcharge' && l.kind !== 'discount') continue;
    const rule = l.ref_id ? a.rules.find((r) => r.id === l.ref_id) : undefined;
    if (!rule) {
      if (!carried(l)) return { error: `«${l.name}» больше недоступна. Обновите страницу` };
      rules.push(l);
      continue;
    }
    if (seen.has('r' + rule.id)) return { error: `«${rule.name}» указана дважды` };
    seen.add('r' + rule.id);
    if (l.kind !== rule.kind) return { error: `«${rule.name}»: неверный тип строки. Обновите страницу` };
    if (!surchargeApplies(rule, a.method, a.category, a.ctx.weight)) return { error: `«${rule.name}» не подходит по условиям (вид доставки, товара или вес)` };
    const expected = surchargeAmount(rule, a.ctx, servicesSum);
    if (Math.abs(expected - l.amount) >= CENT) return { error: `Сумма «${rule.name}» не совпадает с правилом. Обновите страницу и повторите` };
    rules.push({ kind: rule.kind, ref_id: rule.id, name: rule.name, amount: expected, note: l.note ?? null });
  }

  for (const l of a.lines) {
    if (l.kind !== 'adjustment') continue;
    if (adjustments.length >= 1) return { error: 'Ручная корректировка может быть только одна' };
    if (!l.note) return { error: 'Для ручной корректировки укажите комментарий' };
    if (Math.abs(l.amount) < 0.005 || Math.abs(l.amount) > 1_000_000) return { error: 'Сумма корректировки — от 0,01 до 1 000 000 ₽' };
    adjustments.push({ kind: 'adjustment', ref_id: null, name: 'Корректировка', amount: l.amount, note: l.note });
  }

  // Лимит ручной скидки менеджера: в % от суммы расчёта до скидки. Админ не ограничен.
  if (a.maxManagerDiscountPct != null) {
    const discount = adjustments.reduce((s, l) => s + Math.max(0, -l.amount), 0);
    const base = a.ctx.delivery + a.ctx.commission + a.ctx.insurance + servicesSum;
    const limit = round2((base * a.maxManagerDiscountPct) / 100);
    if (discount > limit + CENT) {
      return { error: `Менеджер может дать ручную скидку не больше ${a.maxManagerDiscountPct}% (${money(limit)}). Большую скидку оформляет админ` };
    }
  }
  return { lines: [...services, ...rules, ...adjustments] };
}
