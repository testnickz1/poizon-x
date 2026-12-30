import Link from 'next/link';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { db } from '@/lib/db';
import { money, dateRu } from '@/lib/format';
import type { Period } from '@/lib/benefits';

export default async function PlanBanner({ period }: { period: Period | null }) {
  const prices = await db().from('px_plans').select('price').order('price').limit(1);
  if (!period && !prices.data?.length) return null;
  const code = period?.plan.code ?? 'PLUS';
  return (
    <Link href="/plans" className="xp-banner" data-tier={code}>
      <div className="xp-banner-art" aria-hidden="true">
        <img src={'/plans/' + code.toLowerCase() + '.png'} alt="" />
      </div>
      <div className="xp-kicker"><Sparkles size={14} /> {period ? 'МОЯ ПОДПИСКА' : 'ПОДПИСКИ POIZON X'}</div>
      <strong>{period ? 'X ' + code : 'Меньше сборов за выкуп'}</strong>
      <span>{period ? (period.plan.code === 'BLACK' ? 'Безлимитная экономия' : 'Остаток ' + money(period.remaining)) + ' до ' + dateRu(period.ends_at) :
        'От ' + money(prices.data![0].price) + ' в месяц'}</span>
      <b>{period ? 'Мои льготы' : 'Сравнить тарифы'} <ArrowUpRight size={16}/></b>
    </Link>
  );
}
