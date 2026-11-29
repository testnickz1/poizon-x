import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { SUPPORT_LINK } from '@/lib/config';
import { money, dateRu, TX_KIND, TOPUP_METHODS } from '@/lib/format';
import { createTopup } from '../../actions';
import Submit from '@/components/Submit';
import { Flash, Title } from '@/components/ui';

export default async function BalancePage({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  const u = await requireUser();
  const [{ data: pending }, { data: txs }, s] = await Promise.all([
    db().from('topups').select('*').eq('user_id', u.id).eq('status', 'pending').order('created_at', { ascending: false }),
    db().from('transactions').select('*').eq('user_id', u.id).order('created_at', { ascending: false }).limit(50),
    getSettings(),
  ]);

  return (
    <div className="stack">
      <Title>Баланс</Title>
      <Flash error={searchParams.error} success={searchParams.ok ? 'Заявка отправлена. Менеджер свяжется с вами и зачислит деньги после оплаты.' : undefined} />

      <div className="card balance">
        <div className="small muted">Доступно</div>
        <div className="sum">{money(u.balance)}</div>
      </div>

      <form action={createTopup} className="card stack">
        <h3>Пополнить баланс</h3>
        <label className="field"><span>Сумма, ₽ (от 100)</span><input type="number" name="amount" min={100} step="1" inputMode="numeric" required /></label>
        <label className="field">
          <span>Способ</span>
          <select name="method" required>
            {TOPUP_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <label className="field"><span>Комментарий</span><input type="text" name="comment" /></label>
        <Submit>Отправить заявку</Submit>
        {SUPPORT_LINK && (
          <a href={SUPPORT_LINK} target="_blank" rel="noreferrer" className="btn block">Написать в поддержку</a>
        )}
        <p className="small muted pre">{s.topup_instructions}</p>
      </form>

      {(pending ?? []).length > 0 && (
        <div className="card">
          <h3>Ожидают подтверждения</h3>
          {(pending ?? []).map((t) => (
            <div key={t.id} className="kv">
              <span>{dateRu(t.created_at)} · {t.method}</span>
              <span>{money(t.amount)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <h3>История операций</h3>
        {(txs ?? []).length === 0 && <p className="small muted mt">Операций пока нет</p>}
        {(txs ?? []).map((t) => (
          <div key={t.id} className="row between" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
            <div>
              <div>{TX_KIND[t.kind] ?? t.kind}</div>
              <div className="xs muted">{t.note ? `${t.note} · ` : ''}{dateRu(t.created_at)}</div>
            </div>
            <span className={Number(t.amount) > 0 ? 'plus' : 'minus'}>
              {Number(t.amount) > 0 ? '+' : '−'}{money(Math.abs(Number(t.amount)))}
            </span>
          </div>
        ))}
        <Link href="/more" className="small muted" style={{ display: 'block', marginTop: 10 }}>← Назад</Link>
      </div>
    </div>
  );
}