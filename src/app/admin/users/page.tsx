import Link from 'next/link';
import { requireStaff } from '@/lib/auth';
import { db, User } from '@/lib/db';
import { clientCode } from '@/lib/config';
import { ROLE_LABEL, dateRu, kg, money } from '@/lib/format';
import { tierOf, loadTiers } from '@/lib/loyalty';

export default async function AdminUsers({ searchParams }: { searchParams: { q?: string } }) {
  await requireStaff();
  const q = (searchParams.q ?? '').trim().replace(/[,()%]/g, ' ');
  let query = db().from('users').select('*').order('created_at', { ascending: false }).limit(200);
  if (q) {
    const digits = q.replace(/\D/g, '');
    const parts = [`name.ilike.%${q}%`, `email.ilike.%${q}%`, `telegram_username.ilike.%${q.replace(/^@/, '')}%`];
    if (digits) parts.push(`client_no.eq.${Number(digits)}`);
    query = query.or(parts.join(','));
  }
  const { data } = await query;
  const rows = (data ?? []) as User[];
  const tiers = await loadTiers();

  return (
    <div className="stack">
      <form className="inline-form" method="get">
        <label className="field"><span>Поиск: номер, имя, почта, @username</span><input type="search" name="q" defaultValue={searchParams.q ?? ''} /></label>
        <button className="btn primary">Найти</button>
      </form>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Номер</th><th>Имя</th><th>Контакты</th><th>Баланс</th><th>Выкуп · уровень</th><th>Роль</th><th>Дата</th></tr></thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id}>
                <td><Link href={`/admin/users/${u.id}`} style={{ color: 'var(--accent)' }}>{clientCode(u.client_no)}</Link></td>
                <td>{u.name}</td>
                <td className="small">{u.email || '—'}{u.telegram_username ? <div className="muted">@{u.telegram_username}</div> : null}</td>
                <td>{money(u.balance)}</td>
                <td>{money(u.spent_rub)} · {tierOf(u.spent_rub, tiers).tier.name}</td>
                <td>{ROLE_LABEL[u.role]}</td>
                <td>{dateRu(u.created_at)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="muted">Клиентов не найдено</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}