import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { BOT_USERNAME } from '@/lib/config';
import { getSettings } from '@/lib/settings';
import { loadTiers, tierOf } from '@/lib/loyalty';
import { money } from '@/lib/format';
import Copy from '@/components/Copy';
import { Title } from '@/components/ui';

export default async function ReferralPage() {
  const u = await requireUser();
  const s = await getSettings();
  const tiers = await loadTiers();
  const [{ count }, { data: earned }] = await Promise.all([
    db().from('users').select('id', { count: 'exact', head: true }).eq('referred_by', u.id),
    // Только проценты с заказов друзей: свой приветственный бонус в «заработано на приглашениях» не входит
    db().from('transactions').select('amount').eq('user_id', u.id).eq('kind', 'referral').gt('amount', 0).not('note', 'ilike', 'Приветственный бонус%'),
  ]);
  const earnedSum = (earned ?? []).reduce((a, t) => a + Number(t.amount), 0);
  const { tier, next, progress, tiers: list } = tierOf(u.spent_rub, tiers);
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
        <h3>Уровни и кешбэк</h3>
        <p className="small muted" style={{ marginTop: 4 }}>
          Уровень зависит от суммы выкупленных вами товаров. Вы выкупили на {money(u.spent_rub)}
          {next ? `, до уровня «${next.name}» осталось ${money(Math.max(0, next.from - Number(u.spent_rub)))}` : ''}.
        </p>
        <div className="progress" style={{ marginTop: 8 }}>
          <i style={{ width: `${progress}%` }} />
        </div>
        <div style={{ marginTop: 8 }}>
          {list.map((t) => (
            <div key={t.name} className="kv">
              <span style={{ color: t.name === tier.name ? 'var(--accent)' : undefined, fontWeight: t.name === tier.name ? 700 : 400 }}>
                {t.name}{t.name === tier.name ? ' · ваш' : ''}
              </span>
              <span>{t.from > 0 ? `от ${money(t.from)}` : 'с самого начала'} · {t.pct}%</span>
            </div>
          ))}
        </div>
        <p className="small muted" style={{ marginTop: 8 }}>
          Кешбэк начисляется на баланс в процентах от стоимости товара, когда ваш заказ приехал на склад. Стоимость отправления в кешбэк не входит.
        </p>
      </div>
    </div>
  );
}
