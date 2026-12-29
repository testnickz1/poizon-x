import { requireUser } from '@/lib/auth';
import { pricing } from '@/lib/quotes';
import { money, dateRu } from '@/lib/format';
import PriceCalculator from '@/components/PriceCalculator';
import PlanHistory from '@/components/PlanHistory';
import { Flash, Title } from '@/components/ui';
import Link from 'next/link';

export default async function CalculatorPage({ searchParams }: { searchParams: { error?: string } }) {
  const u = await requireUser(),
    data = await pricing(u.id);
  const p = data.period;
  return (
    <div className="stack">
      <Title>Калькулятор цен</Title>
      <Flash error={searchParams.error} />
      {p && (
        <div className="card">
          X {p.plan.code} до {dateRu(p.ends_at)} · доступно {money(p.remaining)} · доставка {money(p.plan.cap - p.used)}
        </div>
      )}
      <PriceCalculator data={data} />
      <Link href="/plans" className="btn primary block">{p?'Моя подписка':'Сравнить и подключить подписку'}</Link>
      <PlanHistory user={u.id} />
    </div>
  );
}
