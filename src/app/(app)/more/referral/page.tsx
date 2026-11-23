import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { BOT_USERNAME } from '@/lib/config';
import { getSettings } from '@/lib/settings';
import { TIERS, tierOf } from '@/lib/loyalty';
import { money } from '@/lib/format';
import Copy from '@/components/Copy';
import { Title } from '@/components/ui';

export default async function ReferralPage() {
  const u = await requireUser();
  const s = await getSettings();
  const { count } = await db().from('users').select('id', { count: 'exact', head: true }).eq('referred_by', u.id);
  const { tier } = tierOf(u.shipped_kg);
  const link = `https://t.me/${BOT_USERNAME}?start=ref_${u.client_no}`;

  return (
    <div className="stack">
      <Title>Пригласить друга</Title>
      <div className="card">
        <h2>{money(s.referral_bonus)} вам и {money(s.referral_bonus)} другу</h2>
        <p className="small muted" style={{ marginTop: 6 }}>Бонус начислится обоим, когда друг получит первое отправление.</p>
      </div>
      <div className="card stack">
        <div className="small muted">Ваша ссылка</div>
        <div className="break">{link}</div>
        <Copy text={link} label="Копировать ссылку" />
      </div>
      <div className="card row between">
        <span className="muted">Приглашено друзей</span>
        <b>{count ?? 0}</b>
      </div>
      <div className="card">
        <h3>Уровни и кешбэк</h3>
        <div style={{ marginTop: 8 }}>
          {TIERS.map((t) => (
            <div key={t.name} className="kv">
              <span style={{ color: t.name === tier.name ? 'var(--accent)' : undefined, fontWeight: t.name === tier.name ? 700 : 400 }}>
                {t.name}{t.name === tier.name ? ' · ваш' : ''}
              </span>
              <span>от {t.from} кг · {t.pct}%</span>
            </div>
          ))}
        </div>
        <p className="small muted" style={{ marginTop: 8 }}>
          Кешбэк начисляется на баланс с каждого полученного отправления — по вашему уровню на момент получения.
        </p>
      </div>
    </div>
  );
}