import Link from 'next/link';
import { ArrowRight, ShieldCheck, Truck, ShoppingBag, Calculator, Check, CalendarDays } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { pricing } from '@/lib/quotes';
import { money, dateRu } from '@/lib/format';
import { Flash, Title } from '@/components/ui';
import Submit from '@/components/Submit';
import PlanHistory from '@/components/PlanHistory';
import { subscribe } from '../benefits';

export default async function PlansPage({ searchParams }: {searchParams: {plan?:string; error?:string}}){
  const u = await requireUser();
  const {plans, period} = await pricing(u.id);
  const codes = ['LITE','PLUS','BLACK'];
  const list = plans.map(t=>period?.plan.code===t.code?period.plan:t)
    .sort((a,b)=>codes.indexOf(a.code)-codes.indexOf(b.code));
  const plan = list.find(t=>t.code===(searchParams.plan || period?.plan.code || 'PLUS')) ?? list[0];
  if (!plan) return <Title>Тарифы временно недоступны</Title>;
  const lite=plan.code==='LITE';
  const active=period?.plan.code===plan.code;
  const range = plan.high!==null ? money(plan.low)+' – '+money(plan.high) : plan.low?'От '+money(plan.low):'Любая сумма';
  return <div className="stack xp-page">
    <Title>Подписки POIZON X</Title>
    <Flash error={searchParams.error}/>
    {period&&<p className="xp-active">X {period.plan.code} до {dateRu(period.ends_at)} · осталось {money(period.remaining)} льгот</p>}
    <nav className="xp-picker" aria-label="Выбор тарифа">
      {list.map(t=><Link key={t.code} href={'/plans?plan='+t.code} replace scroll={false} data-tier={t.code}
        aria-current={plan.code===t.code?'page':undefined}>
        <strong>X {t.code}</strong><span>{money(t.price)}</span><small>Кэшбэк {t.cashback_pct}%</small>
      </Link>)}
    </nav>
    <section className="xp-pass" data-tier={plan.code}>
      <div className="xp-art">
        <img src={'/plans/'+plan.code.toLowerCase()+'.png'} alt="" fetchPriority="high"/>
      </div>
      <div className="xp-body">
        <div className="xp-head">
          <h2>X {plan.code}</h2>
          <div><strong>{money(plan.price)}</strong> / мес.</div>
        </div>
        <div className="xp-benefits">
          <div><ShoppingBag size={19}/><strong>{lite?'−40%':'0 ₽'}</strong>Комиссия</div>
          <div><ShieldCheck size={19}/><strong>{lite?'−25%':'0 ₽'}</strong>Страховой сбор</div>
        </div>
        <p className="xp-note">В пределах бюджета льгот. Сверх него возможна доплата.</p>
        {plan.code==='BLACK'&&<div className="xp-row"><Truck size={18}/>Скидка 10% на доставку из остатка бюджета, до {money(plan.cap)} в месяц</div>}
        <div className="xp-row"><Check size={18}/>Кэшбэк {plan.cashback_pct}% от стоимости товаров</div>
        <p className="small muted">Ставка зависит от подписки при оплате. Начислим на баланс при поступлении заказа на склад. Доставка и сборы не учитываются.</p>
        <div className="xp-row"><Check size={18}/>{plan.features}</div>
        <dl className="xp-limits">
          <div><dt>Товары в заказе</dt><dd>{range}</dd></div>
          <div><dt>Бюджет на месяц</dt><dd>{money(plan.budget)}</dd></div>
        </dl>
        {plan.high!==null||plan.low>0?<p className="xp-note">Вне диапазона действует обычная цена. Бюджет сохраняется.</p>:null}
        {!period?<form action={subscribe} key={plan.code}>
          <input type="hidden" name="request" value={crypto.randomUUID()}/>
          <input type="hidden" name="version" value={plan.version}/>
          <input type="hidden" name="plan" value={plan.code}/>
          <Submit className="btn block xp-buy" confirm={'Списать с баланса '+money(plan.price)+' за один месяц X '+plan.code+'?'}>Подключить за {money(plan.price)} <ArrowRight size={18}/></Submit>
        </form>:<b className="xp-active">{active?'Подписка активна':'Сменить тариф можно после '+dateRu(period.ends_at)}</b>}
        <p className="xp-note xp-term"><CalendarDays size={15}/>Месяц без автопродления. Остаток не переносится.</p>
      </div>
    </section>
    <Link className="btn block" href="/calculator"><Calculator size={18}/>Рассчитать экономию на заказе</Link>
    <details className="card small"><summary>Как расходуются льготы?</summary>
      <p className="mt">Бюджет покрывает обработку и страхование товаров. Если его не хватает, доплата появится в расчёте до оплаты. Доставка оплачивается после взвешивания. Количество заказов и товаров не ограничено.</p>
    </details>
    <PlanHistory user={u.id}/>
  </div>
}
