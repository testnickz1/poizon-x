import { Gift } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { BOT_USERNAME } from '@/lib/config';
import { dateRu, money } from '@/lib/format';
import { getRequireTelegram, loadCasesView, type CaseInfo } from '@/lib/cases';
import CaseOpener, { PrizeIcon } from '@/components/CaseOpener';
import { Empty, Title } from '@/components/ui';

const pct = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);

/** Короткие подсказки под названием кейса: что в нём можно выиграть (строятся из настоящих призов). */
function teasersOf(c: CaseInfo): string[] {
  const kinds = new Set(c.prizes.filter((p) => p.active && p.weight > 0).map((p) => p.kind));
  const maxMoney = Math.max(0, ...c.prizes.filter((p) => p.kind === 'money' && p.active && p.weight > 0).map((p) => p.amount));
  return [
    maxMoney > 0 ? `до ${money(maxMoney)}` : '',
    kinds.has('free_delivery') ? 'бесплатная доставка' : '',
    kinds.has('free_insurance') ? 'страховка' : '',
    kinds.has('free_processing') ? 'обработка' : '',
    kinds.has('gift') ? 'подарок к посылке' : '',
  ].filter(Boolean);
}

export default async function CasesPage() {
  const u = await requireUser();
  const view = await loadCasesView(u.id);
  // Подсказка про Telegram нужна только для кейсов за регистрацию: выданные админом открываются без условий
  const needTelegram = view.grants.some((g) => !g.manual) && !u.telegram_id && u.role !== 'admin' && (await getRequireTelegram());

  return (
    <div className="stack">
      <Title>Мои кейсы</Title>

      {needTelegram && (
        <div className="card small">
          <b>Привяжите Telegram, чтобы открыть подарок.</b>
          <p className="muted" style={{ marginTop: 4 }}>
            Откройте приложение через бота{BOT_USERNAME ? ` @${BOT_USERNAME}` : ''} и войдите в свой аккаунт: Telegram привяжется автоматически.
          </p>
        </div>
      )}

      {view.grants.map((g) => (
        <div key={g.id} className="card case-card">
          <CaseOpener grantId={g.id} name={g.case.name} hint={g.case.description ?? 'Откройте кейс и получите случайный приз'} teasers={teasersOf(g.case)} />
        </div>
      ))}

      {view.grants.length === 0 && (
        <Empty icon={<Gift size={26} />} title="Пока нет доступных кейсов" text="Новые подарки появятся здесь: за регистрацию, заказы и приглашения друзей." />
      )}

      {view.perks.length > 0 && (
        <>
          <h3 className="muted">Ваши призы</h3>
          <div className="card">
            {view.perks.map((p) => (
              <div key={p.id} className="prize-row">
                <div className="pi"><PrizeIcon kind={p.kind} size={18} /></div>
                <div className="pn">
                  <div>{p.name}</div>
                  <div className="xs muted">
                    {p.kind === 'free_delivery' && p.params?.max_kg ? `До ${p.params.max_kg} кг · ` : ''}
                    Применится к следующему отправлению · до {dateRu(p.expires_at)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {view.cases.map((c) => (
        <div key={c.id} className="stack">
          <h3 className="muted">{c.name}: призы и вероятности</h3>
          <div className="card">
            {c.prizes.map((p) => (
              <div key={p.id} className={`prize-row${p.chance <= 5 ? ' epic' : ''}`}>
                <div className="pi"><PrizeIcon kind={p.kind} size={18} /></div>
                <div className="pn">
                  <div>{p.kind === 'free_delivery' && p.params?.max_kg ? `${p.name} (до ${p.params.max_kg} кг)` : p.name}</div>
                  <div className="bar"><i style={{ width: `${Math.min(100, p.chance)}%` }} /></div>
                </div>
                <div className="pc">{pct(p.chance)}%</div>
              </div>
            ))}
          </div>
          <p className="xs muted">
            Приз определяется случайно на сервере. Денежные призы зачисляются на ваш баланс, остальные действуют {c.perk_days} дн. и применяются к одному отправлению.
          </p>
        </div>
      ))}

      {view.openings.length > 0 && (
        <>
          <h3 className="muted">История наград</h3>
          <div className="card">
            {view.openings.map((o) => (
              <div key={o.id} className="prize-row">
                <div className="pi"><PrizeIcon kind={o.prize_kind} size={18} /></div>
                <div className="pn">
                  <div>{o.prize_kind === 'money' ? `+${money(o.prize_amount)} на баланс` : o.prize_name}</div>
                  <div className="xs muted">{o.case_name} · {dateRu(o.created_at)}</div>
                </div>
                <div className="xs muted">{pct(o.chance_pct)}%</div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
