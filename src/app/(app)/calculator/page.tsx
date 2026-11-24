import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import type { Rule } from '@/lib/commission';
import type { Tariff } from '@/lib/pricing';
import PriceCalculator from '@/components/PriceCalculator';
import { Title } from '@/components/ui';

export default async function CalculatorPage() {
  await requireUser();
  const [s, { data: rulesData }, { data: tariffsData }] = await Promise.all([
    getSettings(),
    db().from('commission_rules').select('*').eq('active', true).order('sort').order('min_kg'),
    db().from('delivery_tariffs').select('*').eq('active', true).order('sort').order('name'),
  ]);

  const rules: Rule[] = (rulesData ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category,
    min_kg: Number(r.min_kg),
    max_kg: r.max_kg == null ? null : Number(r.max_kg),
    fee_type: r.fee_type,
    value: Number(r.value),
  }));
  const tariffs: Tariff[] = (tariffsData ?? []).map((t) => ({ id: t.id, name: t.name, per_kg: Number(t.per_kg), min_cost: Number(t.min_cost) }));

  return (
    <div className="stack">
      <Title>Калькулятор цен</Title>
      <p className="small muted">Узнайте полную стоимость товара с доставкой до выкупа: курс, комиссия, страховка и доставка считаются по текущим тарифам.</p>
      <PriceCalculator config={{ rate: s.cny_rate, fallbackFee: s.service_fee, insurancePct: s.insurance_percent, rules, tariffs }} />
    </div>
  );
}
