import { db } from '@/lib/db';
import { money, dateRu } from '@/lib/format';
export default async function PlanHistory({ user }: { user: string }) {
  const { data } = await db()
    .from('px_periods')
    .select('plan,remaining,used,starts_at,ends_at,px_usage(kind,fee_saved,spent,shipping,created_at,released_at,retained)')
    .eq('user_id', user)
    .order('starts_at', { ascending: false });
  return (
    <>
      {data?.map((p) => (
        <details key={p.starts_at} className="card">
          <summary>
            X {p.plan.code} · до {dateRu(p.ends_at)} · {p.plan.code === 'BLACK' && p.plan.savings_model === 2 ? 'Сборы без лимита' : 'Остаток ' + money(p.remaining)}
          </summary>
          <p>
            Подключение {dateRu(p.starts_at)} · {money(p.plan.price)}. Скидки на доставку {money(p.used)}
          </p>
          {p.px_usage.map((r: any, i: number) => (
            <p key={i}>
              {dateRu(r.created_at)} · {r.kind === 'order' ? 'Заказ' : 'Доставка'} · {money(r.fee_saved == null ? r.spent : r.fee_saved + r.shipping)}{' '}
              {r.released_at && '· возвращено ' + money(r.fee_saved == null ? r.spent - r.retained : r.fee_saved + r.shipping)}
            </p>
          ))}
        </details>
      ))}
    </>
  );
}
