import { serviceAvailable, serviceAmount, type ExtraService } from './extras';
import { db } from './db';
import { getSettings } from './settings';
import { cartEstimate, type Position, type EstimateInput, type EstimateConfig } from './pricing';
import { quote, type Period, type Plan, type Terms } from './benefits';
import { round2 } from './moneyMath';

export async function membership(user: string) {
  const { data, error } = await db()
    .from('px_periods')
    .select('id,plan,remaining,used,ends_at')
    .eq('user_id', user)
    .lte('starts_at', new Date().toISOString())
    .gt('ends_at', new Date().toISOString())
    .maybeSingle();
  if (error) throw error;
  return data as Period | null;
}
export async function pricing(user: string) {
  const [s, period, r, t, p, services] = await Promise.all([
    getSettings(),
    membership(user),
    db()
      .from('commission_rules')
      .select('id,name,category,fee_type,value,minimum,unit,active,sort')
      .eq('active', true)
      .order('sort')
      .order('min_kg'),
    db().from('delivery_tariffs').select('id,name,per_kg,min_cost,days').eq('active', true).eq('client_rub', true).order('sort'),
    db().from('px_plans').select('code,price,low,high,budget,reserve,cap,features,version,cashback_pct').order('price'),
    db()
      .from('extra_services')
      .select('id,name,description,calc_type,value,methods,categories,client_choice,active,included')
      .eq('active', true)
      .eq('client_choice', true)
      .order('sort'),
  ]);
  if (!services.data || !r.data || !t.data || !p.data || s.px_insurance == null) throw Error('Не загружены тарифы');
  const config: EstimateConfig = {
    rate: s.cny_rate,
    fallbackFee: s.service_fee,
    insurancePct: s.px_insurance,
    rules: r.data,
    tariffs: t.data,
  };
  return {
    s,
    config,
    period,
    services: services.data.filter((x) => x.active && x.client_choice) as (ExtraService & { included: string[] })[],
    plans: p.data as Plan[],
  };
}
export type Pricing = Awaited<ReturnType<typeof pricing>>;
export type Options = { services: string[] };
export function readOptions(fd: FormData): Options {
  return {
    services: Array.from(new Set(fd.getAll('optional_service').map(String))),
  };
}
export function calculate(
  data: Pricing,
  input: EstimateInput,
  covered: boolean,
  handling = data.s.px_handling,
  others: Position[] = [],
  selection: Options = { services: [] },
) {
  // The client chooses extra services only. Both fees come from server rules.
  const e = cartEstimate(input, others, data.config);
  const selectedServices = data.services.filter(
    (s) => selection.services.includes(s.id) && serviceAvailable(s, e.tariffName ?? '', input.category),
  );
  const lines = selectedServices.map((s) => ({
    id: s.id,
    name: s.name,
    amount: serviceAmount(s, {
      weight: input.weightKg,
      places: 1,
      goodsRub: e.goods,
      delivery: e.delivery,
      commission: e.commission,
      insurance: e.insurance,
    }),
    included: s.included ?? [],
  }));
  const extra = (code?: string) => round2(lines.reduce((sum, l) => sum + (code && l.included.includes(code) ? 0 : l.amount), 0));
  e.total = round2(e.goods + e.commission + e.insurance + e.delivery + extra());

  const terms: Terms = {
    ...e,
    delivery: input.weightKg && e.tariffName ? e.delivery : null,
    handling,
    covered,
    factor: data.s.px_factor,
    minMargin: data.s.px_margin,
  };
  const current = data.period ?? undefined;
  const options = [undefined, ...data.plans].map((plan) => {
    const services = extra(plan?.code);
    const { x, spent, review, ...q } = quote({ ...terms, extras: services }, plan, current);
    q.ordinary = e.total;
    q.saving = round2(q.ordinary - q.withPlan);
    const limits = current?.plan.code === plan?.code && current ? current.plan : plan;
    const threshold = limits && !q.eligible ? {low:limits.low,high:limits.high} : null;
    return { ...q, threshold, services, review: review.length > 0, available: !current || !plan || plan.code === current.plan.code };
  });
  const selected = quote({ ...terms, delivery: null }, current?.plan, current);
  return { e, terms, options, selected, lines, standardFee: e.commission, standardInsurance: e.insurance };
}
export function lockInfo(period: Period | null) {
  return {
    version: crypto.randomUUID(),
    date: new Date().toISOString(),
    period: period?.id ?? null,
    before: period?.remaining ?? 0,
    usedBefore: period?.used ?? 0,
  };
}
export async function shipmentContext(id: string) {
  const { data: parcels, error } = await db().from('parcels').select('order_id').eq('shipment_id', id);
  if (error || !parcels.length) throw Error('Нет посылок');
  const ids = Array.from(new Set(parcels.map((x) => x.order_id).filter(Boolean)));
  const { data: orders } = ids.length
    ? await db().from('orders').select('price_cny,qty,rate,total_rub,px_quote').in('id', ids)
    : { data: [] };
  if (!orders || orders.length !== ids.length) throw Error('Проверьте состав отправления');
  const modern = orders.filter((o) => o.px_quote);
  const legacy = orders.filter((o) => !o.px_quote);
  const goodsRub = round2(
    legacy.reduce(
      (a, o) => a + (o.price_cny != null && o.rate != null ? round2(o.price_cny * o.qty * o.rate) : Number(o.total_rub) || 0),
      0,
    ),
  );
  const estimated =
    modern.length && modern.every((o) => o.px_quote.estimate != null)
      ? round2(modern.reduce((a, o) => a + o.px_quote.estimate, 0))
      : null;
  const serviceBase = round2(goodsRub + modern.reduce((sum, o) => sum + o.px_quote.goods, 0));
  return {
    goodsRub,
    serviceBase,
    places: parcels.length,
    modern,
    onlyModern: modern.length > 0 && !legacy.length && parcels.every((p) => p.order_id),
    estimated,
  };
}
