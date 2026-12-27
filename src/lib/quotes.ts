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
    .gt('ends_at', new Date().toISOString())
    .maybeSingle();
  if (error) throw error;
  return data as Period | null;
}
export async function pricing(user: string) {
  const [s, period, r, t, p] = await Promise.all([
    getSettings(),
    membership(user),
    db()
      .from('commission_rules')
      .select('id,name,category,fee_type,value,minimum,unit,active,sort')
      .eq('active', true)
      .order('sort')
      .order('min_kg'),
    db().from('delivery_tariffs').select('id,name,per_kg,min_cost,days').eq('active', true).eq('client_rub', true).order('sort'),
    db().from('px_plans').select('code,price,low,high,budget,reserve,cap,features,version').order('price'),
  ]);
  if (!r.data || !t.data || !p.data || s.px_insurance == null) throw Error('Не загружены тарифы');
  const config: EstimateConfig = {
    rate: s.cny_rate,
    fallbackFee: s.service_fee,
    insurancePct: s.px_insurance,
    rules: r.data,
    tariffs: t.data,
  };
  return { s, config, period, plans: p.data as Plan[] };
}
export type Pricing = Awaited<ReturnType<typeof pricing>>;
export function calculate(
  data: Pricing,
  input: EstimateInput,
  covered: boolean,
  handling = data.s.px_handling,
  others: Position[] = [],
) {
  const e = cartEstimate(input, others, data.config);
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
    const { x, spent, review, ...q } = quote(terms, plan, current);
    return { ...q, review: review.length > 0, available: !current || !plan || plan.code === current.plan.code };
  });
  const selected = quote({ ...terms, delivery: null }, current?.plan, current);
  return { e, terms, options, selected };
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
