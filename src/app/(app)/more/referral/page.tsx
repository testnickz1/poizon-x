import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { BOT_USERNAME } from '@/lib/config';
import { getSettings } from '@/lib/settings';
import Link from 'next/link';
import { membership } from '@/lib/quotes';
import { money } from '@/lib/format';
import Copy from '@/components/Copy';
import { Title } from '@/components/ui';

export default async function ReferralPage() {
  const u = await requireUser();
  const s = await getSettings();
  const period = await membership(u.id);
  const [{ count }, { data: earned }] = await Promise.all([
    db().from('users').select('id', { count: 'exact', head: true }).eq('referred_by', u.id),
    // Только проценты с заказов друзей: свой приветственный бонус в «заработано на приглашениях» не входит
    db().from('transactions').select('amount').eq('user_id', u.id).eq('kind', 'referral').gt('amount', 0).not('note', 'ilike', 'Приветственный бонус%'),
  ]);
  const earnedSum = (earned ?? []).reduce((a, t) => a + Number(t.amount), 0);

  const link = `https://t.me/${BOT_USERNAME}?start=ref_${u.client_no}`;
  const term = s.referral_months > 0 ? ` в течение ${s.referral_months} мес. после регистрации друга` : '';

  return (
    <div className="stack">
      <Title>Пригласить друга</Title>
      <div className="card stack">
        <h2>Вам {s.referral_percent}% с заказов друга</h2>
        <p className="small muted">
          Когда заказ вашего друга приедет на склад, вы получите {s.referral_percent}% от стоимости его товара на баланс{term}. Это с каждого заказа, не один раз.
        </p>
        {s.referral_bonus > 0 && (
          <p className="small muted">
            А другу мы дарим {money(s.referral_bonus)} на баланс, когда приедет его первый заказ.
          </p>
        )}
      </div>
      <div className="card stack">
        <div className="small muted">Ваша ссылка</div>
        <div className="break">{link}</div>
        <Copy text={link} label="Копировать ссылку" />
      </div>
      <div className="card">
        <div className="row between">
          <span className="muted">Приглашено друзей</span>
          <b>{count ?? 0}</b>
        </div>
        <div className="row between" style={{ marginTop: 8 }}>
          <span className="muted">Заработано на приглашениях</span>
          <b>{money(earnedSum)}</b>
        </div>
      </div>
      <div className="card">
        <h3>Ваш кэшбэк · {period?.plan.cashback_pct ?? 0}%</h3>
        <p className="small muted mt">
          Ставка зависит от подписки на момент оплаты. Когда заказ поступит на склад, начислим кэшбэк за товары без учёта доставки и сборов.
          Без подписки кэшбэк не начисляется. Бонусы за приглашения действуют отдельно.
        </p>
        <Link className="btn block mt" href="/plans">Сравнить подписки</Link>
      </div>
    </div>
  );
}
