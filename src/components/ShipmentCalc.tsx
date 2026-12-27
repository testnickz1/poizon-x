'use client';

import { useEffect, useMemo, useState } from 'react';
import { shippingDiscount, type Period } from '@/lib/benefits';
import Submit from './Submit';
import { matchRules, ruleFee, ruleValueLabel, round2, uniqueCategories, type Rule } from '@/lib/commission';
import { deliveryCost } from '@/lib/pricing';
import { perkLinesFor, type PerkRow } from '@/lib/perks';
import {
  defaultQty,
  serviceAmount,
  serviceAvailable,
  serviceValueLabel,
  sumLines,
  surchargeAmount,
  surchargeApplies,
  surchargeValueLabel,
  type CalcContext,
  type ExtraService,
  type Line,
  type SurchargeRule,
} from '@/lib/extras';

const fmt = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);
const signed = (n: number) => `${n < 0 ? '−' : '+'}${fmt(Math.abs(n))} ₽`;
const toNum = (s: string) => {
  const v = Number(String(s).replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(v) && v > 0 ? v : 0;
};
const toSigned = (s: string) => {
  const v = Number(String(s).replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(v) ? v : 0;
};

type Props = {
  serviceBase: number;
  black: Period | null;
  prepaid: boolean;
  regulated: boolean;
  action: (fd: FormData) => Promise<void>;
  shipmentId: string;
  rules: Rule[];
  goodsRub: number;
  defaultWeight: number;
  insurancePct: number;
  fallbackFee: number;
  tariff?: { name: string; per_kg: number; min_cost: number } | null; // тариф доставки по виду доставки
  method?: string; // вид доставки, выбранный клиентом
  places?: number; // число мест (посылок)
  services?: ExtraService[]; // активные услуги
  surcharges?: SurchargeRule[]; // активные надбавки и скидки
  requestedServiceIds?: string[]; // услуги, выбранные клиентом при оформлении
  initialLines?: Line[]; // строки уже сохранённого расчёта (без призов)
  perks?: PerkRow[]; // призы клиента из кейсов: применяются автоматически при сохранении расчёта
  hasSavedCalc?: boolean; // расчёт уже сохранялся (даже если в нём не было услуг и надбавок)
  initial: {
    delivery: number | null;
    insurance: number | null;
    commission: number | null;
    category: string | null;
    ruleId: string | null;
  };
};

/** Расчёт отправления: доставка + страховка + комиссия + услуги + надбавки/скидки + ручная корректировка. */
export default function ShipmentCalc({
  action,
  shipmentId,
  rules,
  goodsRub,
  serviceBase,
  black,
  defaultWeight,
  prepaid,
  regulated,
  insurancePct,
  fallbackFee,
  tariff = null,
  method = '',
  places = 1,
  services = [],
  surcharges = [],
  requestedServiceIds = [],
  initialLines = [],
  perks = [],
  hasSavedCalc = false,
  initial,
}: Props) {
  const [weight, setWeight] = useState(defaultWeight ? String(defaultWeight) : '');
  const [category, setCategory] = useState(initial.category ?? '');
  const [ruleId, setRuleId] = useState(initial.ruleId ?? '');
  const [delivery, setDelivery] = useState(initial.delivery != null ? String(initial.delivery) : '');
  const [insurance, setInsurance] = useState(
    initial.insurance != null
      ? String(initial.insurance)
      : insurancePct > 0 && goodsRub > 0
        ? String(round2((goodsRub * insurancePct) / 100))
        : '',
  );
  const [commission, setCommission] = useState(initial.commission != null ? String(initial.commission) : '');
  const [touched, setTouched] = useState(initial.commission != null);
  const [deliveryTouched, setDeliveryTouched] = useState(initial.delivery != null);

  // Выбранные услуги: id -> количество. Если расчёт уже сохранялся — берём его; иначе то, что выбрал клиент.
  const [picked, setPicked] = useState<Record<string, number>>(() => {
    const m: Record<string, number> = {};
    const saved = initialLines.filter((l) => l.kind === 'service' && l.ref_id && services.some((s) => s.id === l.ref_id));
    // Расчёт уже сохранялся (даже без услуг) — берём только его, чтобы убранная менеджером услуга не вернулась; иначе — выбор клиента
    const ids =
      hasSavedCalc || saved.length > 0
        ? saved.map((l) => l.ref_id as string)
        : requestedServiceIds.filter((id) => services.some((s) => s.id === id));
    for (const id of ids) {
      const svc = services.find((s) => s.id === id);
      if (svc) m[id] = defaultQty(svc, { places });
    }
    return m;
  });
  // Ручной выбор надбавок: id -> вкл/выкл. Без записи действует «автоматически по условиям».
  const [override, setOverride] = useState<Record<string, boolean>>(() => {
    const o: Record<string, boolean> = {};
    if (hasSavedCalc) {
      const saved = new Set(initialLines.filter((l) => l.kind === 'surcharge' || l.kind === 'discount').map((l) => l.ref_id));
      for (const r of surcharges) {
        const wasOn = saved.has(r.id);
        // Ручное правило включаем, только если оно было в расчёте.
        // Автоматическое отключаем, только если оно подходило при прошлом расчёте, но менеджер его выключил.
        // Остальным даём считаться по условиям (иначе после смены веса надбавки молча пропадали).
        if (!r.auto_apply) {
          if (wasOn) o[r.id] = true;
        } else if (!wasOn && surchargeApplies(r, method, initial.category ?? '', defaultWeight)) {
          o[r.id] = false;
        }
      }
    }
    return o;
  });
  // Строки старого расчёта, которых уже нет в каталоге (услугу выключили или удалили): переносим как есть, если оставить галочку
  const legacy = useMemo(
    () =>
      initialLines.filter((l) => {
        if (l.kind === 'adjustment') return false;
        const inCatalog = l.kind === 'service' ? services.some((s) => s.id === l.ref_id) : surcharges.some((r) => r.id === l.ref_id);
        return !inCatalog;
      }),
    [initialLines, services, surcharges],
  );
  const [legacyOn, setLegacyOn] = useState<boolean[]>(() => legacy.map(() => true));
  const savedAdj = initialLines.find((l) => l.kind === 'adjustment');
  const [adjAmount, setAdjAmount] = useState(savedAdj ? String(savedAdj.amount) : '');
  const [adjNote, setAdjNote] = useState(savedAdj?.note ?? '');

  const categories = useMemo(() => uniqueCategories(rules), [rules]);
  const w = toNum(weight);
  const matches = useMemo(() => matchRules(rules, category), [rules, category]);
  const chosen = useMemo(
    () => (ruleId ? (rules.find((r) => r.id === ruleId) ?? null) : (matches[0] ?? null)),
    [ruleId, rules, matches],
  );
  const suggested = useMemo(() => (chosen ? ruleFee(chosen, w, goodsRub) : fallbackFee), [chosen, w, goodsRub, fallbackFee]);

  useEffect(() => {
    if (!touched) setCommission(w > 0 || chosen ? String(suggested) : '');
  }, [suggested, touched, w, chosen]);

  // Доставка по тарифу вида доставки, пока менеджер не ввёл свою сумму
  useEffect(() => {
    if (!deliveryTouched && tariff && w > 0) setDelivery(String(deliveryCost(tariff, w)));
  }, [deliveryTouched, tariff, w]);

  const ctx: CalcContext = {
    weight: w,
    places,
    goodsRub: serviceBase,
    delivery: regulated ? deliveryCost(tariff, w) : toNum(delivery),
    commission: prepaid ? 0 : toNum(commission),
    insurance: prepaid ? 0 : toNum(insurance),
  };

  const availableServices = useMemo(() => services.filter((s) => serviceAvailable(s, method, category)), [services, method, category]);
  const applicableSurcharges = useMemo(
    () => surcharges.filter((r) => surchargeApplies(r, method, category, w)),
    [surcharges, method, category, w],
  );

  const serviceLines: Line[] = availableServices
    .filter((s) => picked[s.id] != null)
    .map((s) => ({ kind: 'service' as const, ref_id: s.id, name: s.name, amount: serviceAmount(s, ctx, picked[s.id]) }));
  const legacyLines = legacy.filter((_, i) => legacyOn[i]);
  const servicesSum = sumLines(serviceLines) + sumLines(legacyLines.filter((l) => l.kind === 'service'));

  const surchargeLines: Line[] = applicableSurcharges
    .filter((r) => override[r.id] ?? r.auto_apply)
    .map((r) => ({ kind: r.kind, ref_id: r.id, name: r.name, amount: surchargeAmount(r, ctx, servicesSum) }));

  const adj = toSigned(adjAmount);
  const adjLine: Line[] =
    adj !== 0 ? [{ kind: 'adjustment', ref_id: null, name: 'Корректировка', amount: round2(adj), note: adjNote.trim() || null }] : [];
  const lines: Line[] = [...serviceLines, ...legacyLines, ...surchargeLines, ...adjLine];
  const extras = sumLines(lines);
  const base = round2(ctx.delivery + ctx.insurance + ctx.commission);
  // Призы из кейсов считаются так же, как на сервере (там итог окончательный): здесь только предпросмотр
  const perkRes = perkLinesFor(
    perks,
    { weight: w, delivery: ctx.delivery, commission: ctx.commission, insurance: ctx.insurance },
    method,
    round2(base + extras),
  );
  const k =
    black && !perks.some((p) => p.kind === 'free_delivery' && perkRes.ids.includes(p.id))
      ? shippingDiscount(ctx.delivery, black.remaining, black.used, black.plan)
      : 0;
  const total = round2(base + extras + sumLines(perkRes.lines) - k);
  const adjNoteMissing = adj !== 0 && !adjNote.trim();

  return (
    <form action={action} className="card stack">
      <h3>Расчёт</h3>
      <input type="hidden" name="id" value={shipmentId} />
      {prepaid && <p className="small">Товар и сборы оплачены. Льготы на доставку проверит сервер.</p>}
      <input type="hidden" name="rule_id" value={chosen && Number(commission) === suggested ? chosen.id : ''} />
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />

      <div className="inline-form">
        <label className="field">
          <span>Вес после упаковки, кг</span>
          <input
            type="number"
            step="0.001"
            min="0"
            name="weight"
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            required
          />
        </label>
        <label className="field">
          <span>Вид товара</span>
          <select
            name="category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setRuleId('');
              setTouched(false);
            }}
          >
            <option value="">Любой / общий</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="field">
        <span>Правило комиссии</span>
        <select
          value={ruleId}
          onChange={(e) => {
            setRuleId(e.target.value);
            setTouched(false);
          }}
        >
          <option value="">{matches[0] ? `Авто: ${matches[0].name}` : 'Нет подходящего — стандартная комиссия'}</option>
          {matches.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} · {ruleValueLabel(r)}
            </option>
          ))}
        </select>
      </label>

      <div className="inline-form">
        <label className="field">
          <span>Доставка, ₽{tariff && !deliveryTouched ? ' (по тарифу)' : ''}</span>
          <input
            type="number"
            step="0.01"
            min="0"
            name="delivery"
            readOnly={regulated}
            value={regulated ? ctx.delivery : delivery}
            onChange={(e) => {
              setDelivery(e.target.value);
              setDeliveryTouched(true);
            }}
          />
        </label>
        <label className="field">
          <span>Страховка, ₽</span>
          <input
            type="number"
            step="0.01"
            min="0"
            name="insurance"
            readOnly={prepaid}
            value={prepaid ? 0 : insurance}
            onChange={(e) => setInsurance(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Комиссия, ₽</span>
          <input
            type="number"
            step="0.01"
            min="0"
            name="commission"
            readOnly={prepaid}
            value={prepaid ? 0 : commission}
            onChange={(e) => {
              setCommission(e.target.value);
              setTouched(true);
            }}
          />
        </label>
      </div>

      <div className="row between small muted">
        <span>
          {chosen
            ? `По правилу «${chosen.name}»: ${fmt(suggested)} ₽`
            : `Правила не подошли, стандартная комиссия: ${fmt(fallbackFee)} ₽`}
          {goodsRub > 0 ? ` · стоимость товара ${fmt(goodsRub)} ₽` : ''}
        </span>
        {touched && (
          <button type="button" className="btn sm" onClick={() => setTouched(false)}>
            Подставить по правилу
          </button>
        )}
      </div>

      {(availableServices.length > 0 || legacy.some((l) => l.kind === 'service')) && (
        <div className="stack">
          <h3>Доп. услуги</h3>
          {availableServices.map((s) => {
            const on = picked[s.id] != null;
            const asked = requestedServiceIds.includes(s.id);
            return (
              <div key={s.id} className="row between wrap">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(e) =>
                      setPicked((p) => {
                        const n = { ...p };
                        if (e.target.checked) n[s.id] = defaultQty(s, { places });
                        else delete n[s.id];
                        return n;
                      })
                    }
                  />
                  <span>
                    {s.name} <span className="muted small">· {serviceValueLabel(s)}</span>
                    {asked && (
                      <span className="small" style={{ color: 'var(--accent)' }}>
                        {' '}
                        · выбрал клиент
                      </span>
                    )}
                  </span>
                </label>
                <span className="row small">
                  {on && (s.calc_type === 'per_place' || s.calc_type === 'fixed') && (
                    <label className="row small muted">
                      кол-во
                      <input
                        type="number"
                        min="1"
                        step="1"
                        style={{ width: 64 }}
                        value={picked[s.id]}
                        onChange={(e) => setPicked((p) => ({ ...p, [s.id]: Math.max(1, Math.floor(Number(e.target.value) || 1)) }))}
                      />
                    </label>
                  )}
                  <b>{on ? signed(serviceAmount(s, ctx, picked[s.id])) : ''}</b>
                </span>
              </div>
            );
          })}
          {legacy.map((l, i) =>
            l.kind === 'service' ? (
              <label key={`lg${i}`} className="check">
                <input
                  type="checkbox"
                  checked={legacyOn[i]}
                  onChange={(e) => setLegacyOn((a) => a.map((v, j) => (j === i ? e.target.checked : v)))}
                />
                <span>
                  {l.name} <span className="muted small">· из прошлого расчёта (в каталоге уже нет) · {signed(l.amount)}</span>
                </span>
              </label>
            ) : null,
          )}
        </div>
      )}

      {(applicableSurcharges.length > 0 || legacy.some((l) => l.kind !== 'service')) && (
        <div className="stack">
          <h3>Надбавки и скидки</h3>
          {applicableSurcharges.map((r) => {
            const on = override[r.id] ?? r.auto_apply;
            const amount = surchargeAmount(r, ctx, servicesSum);
            return (
              <div key={r.id} className="row between wrap">
                <label className="check">
                  <input type="checkbox" checked={on} onChange={(e) => setOverride((o) => ({ ...o, [r.id]: e.target.checked }))} />
                  <span>
                    {r.name}{' '}
                    <span className="muted small">
                      · {surchargeValueLabel(r)}
                      {r.auto_apply ? ' · авто' : ''}
                    </span>
                  </span>
                </label>
                <b className="small">{on ? signed(amount) : ''}</b>
              </div>
            );
          })}
          {legacy.map((l, i) =>
            l.kind !== 'service' ? (
              <label key={`lg${i}`} className="check">
                <input
                  type="checkbox"
                  checked={legacyOn[i]}
                  onChange={(e) => setLegacyOn((a) => a.map((v, j) => (j === i ? e.target.checked : v)))}
                />
                <span>
                  {l.name} <span className="muted small">· из прошлого расчёта (в каталоге уже нет) · {signed(l.amount)}</span>
                </span>
              </label>
            ) : null,
          )}
        </div>
      )}

      <div className="stack">
        <h3>Ручная корректировка</h3>
        <div className="inline-form">
          <label className="field">
            <span>Сумма, ₽ (минус — скидка)</span>
            <input type="number" step="0.01" value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} placeholder="0" />
          </label>
          <label className="field">
            <span>Комментарий{adj !== 0 ? ' (обязательно)' : ''}</span>
            <input
              type="text"
              value={adjNote}
              onChange={(e) => setAdjNote(e.target.value)}
              maxLength={300}
              placeholder="Например: скидка постоянному клиенту"
            />
          </label>
        </div>
        {adjNoteMissing && (
          <div className="small" style={{ color: 'var(--danger, #c0392b)' }}>
            Укажите комментарий к корректировке
          </div>
        )}
      </div>

      <div className="card stack" style={{ background: 'var(--surface-2, rgba(0,0,0,0.03))' }}>
        <div className="small muted">Чек для клиента</div>
        <div className="row between">
          <span>Доставка</span>
          <span>{fmt(ctx.delivery)} ₽</span>
        </div>
        <div className="row between">
          <span>Страховка</span>
          <span>{fmt(ctx.insurance)} ₽</span>
        </div>
        <div className="row between">
          <span>Комиссия</span>
          <span>{fmt(ctx.commission)} ₽</span>
        </div>
        {lines.map((l, i) => (
          <div key={i} className="row between">
            <span>
              {l.name}
              {l.note ? <span className="muted small"> · {l.note}</span> : null}
            </span>
            <span>{signed(l.amount)}</span>
          </div>
        ))}
        {k > 0 && (
          <div className="row between">
            <span>X BLACK</span>
            <span>−{fmt(k)} ₽</span>
          </div>
        )}
        {perkRes.lines.map((l, i) => (
          <div key={`pk${i}`} className="row between">
            <span>
              🎁 {l.name}
              {l.note ? <span className="muted small"> · {l.note}</span> : null}
            </span>
            <span>{signed(l.amount)}</span>
          </div>
        ))}
        <div className="row between">
          <span className="muted">Итого к оплате клиентом</span>
          <b className="estimate-sum">{fmt(total)} ₽</b>
        </div>
      </div>
      <Submit>{adjNoteMissing ? 'Укажите комментарий' : 'Рассчитать и уведомить'}</Submit>
    </form>
  );
}
