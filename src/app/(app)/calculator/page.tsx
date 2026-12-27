import { requireUser } from '@/lib/auth';
import { pricing } from '@/lib/quotes';
import { money, dateRu } from '@/lib/format';
import PriceCalculator from '@/components/PriceCalculator';
import PlanHistory from '@/components/PlanHistory';
import { Flash, Title } from '@/components/ui';
import Submit from '@/components/Submit';
import { subscribe } from '../benefits';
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
      <h3>Подписки на месяц</h3>
      <p className="small">
        Без автопродления и переноса остатка. Льготы зависят от стоимости каждого заказа и доступного бюджета. После исчерпания
        возможна доплата.
      </p>
      {data.plans.map((t) => (
        <form action={subscribe} className="card stack" key={t.code}>
          <h3>
            X {t.code} · {money(t.price)}
          </h3>
          <p>{t.features}</p>
          <p>
            {t.high ? money(t.low) + ' — ' + money(t.high) : 'Любая стоимость'} · бюджет {money(t.budget)}
          </p>
          <p>
            {t.code === 'LITE' ? '−40% комиссии, −25% страхового сбора' : '−100% комиссии и страхового сбора'}
            {t.code === 'BLACK' ? ' · −10% доставки до ' + money(t.cap) : ''}
          </p>
          {!p && (
            <>
              <input type="hidden" name="request" value={crypto.randomUUID()} />
              <input type="hidden" name="version" value={t.version} />
              <input type="hidden" name="plan" value={t.code} />
              <Submit confirm={'Списать ' + money(t.price) + ' за месяц X ' + t.code + '?'}>Подключить за {money(t.price)}</Submit>
            </>
          )}
        </form>
      ))}
      <PlanHistory user={u.id} />
    </div>
  );
}
