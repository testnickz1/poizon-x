import OrderEstimate from './OrderEstimate';
import { uniqueCategories } from '@/lib/commission';
import type { Pricing } from '@/lib/quotes';
export function choices({ config, period, services, plans }: Pricing) {
  return {
    rate: config.rate,
    insurance: config.insurancePct,
    plusPrice: plans.find((x) => x.code === 'PLUS')?.price,
    services: services.map(({ id, name, methods, categories, calc_type, value, included }) => ({
      id,
      name,
      methods,
      categories,
      calc_type,
      value,
      included,
    })),
    active: period?.plan.code,
    cashback: plans.map(({code, cashback_pct}) => ({code, pct: period?.plan.code === code ? period.plan.cashback_pct : cashback_pct})),
    categories: uniqueCategories(config.rules),
    tariffs: config.tariffs as ((typeof config.tariffs)[number] & { days?: string })[],
  };
}
export type Choices = ReturnType<typeof choices>;
export default function PriceCalculator({ data }: { data: Pricing }) {
  return (
    <form className="card stack">
      <div className="inline-form">
        <label className="field">
          <span>Цена за штуку</span>
          <input name="price_cny" type="number" min=".01" step=".01" required />
        </label>
        <label className="field">
          <span>Количество</span>
          <input name="qty" type="number" defaultValue="1" min="1" required />
        </label>
      </div>
      <OrderEstimate choices={choices(data)} />
    </form>
  );
}
