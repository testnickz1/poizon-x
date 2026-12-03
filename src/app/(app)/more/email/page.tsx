import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { mailEnabled } from '@/lib/mail';
import { Flash, Title } from '@/components/ui';
import Submit from '@/components/Submit';
import { confirmEmailCode, requestEmailCode } from './actions';

export const dynamic = 'force-dynamic';

export default async function EmailPage({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  const u = await requireUser();
  const enabled = mailEnabled();
  // Отправленный и ещё не истёкший код: тогда показываем ввод кода
  const { data: pending } = await db()
    .from('email_codes')
    .select('email,expires_at')
    .eq('user_id', u.id)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  return (
    <div className="stack">
      <Title>Почта</Title>
      <Flash error={searchParams.error} success={searchParams.ok} />

      <div className="card">
        <div className="small muted">Текущая почта</div>
        <b>{u.email || 'не указана'}</b>
        <div className="small" style={{ marginTop: 4, color: u.email_verified_at ? 'var(--ok)' : 'var(--muted)' }}>
          {u.email_verified_at ? 'Подтверждена' : u.email ? 'Не подтверждена' : 'Укажите почту и подтвердите её кодом из письма'}
        </div>
      </div>

      {!enabled && <div className="card small muted">Отправка писем пока не настроена, подтвердить почту сейчас нельзя.</div>}

      {enabled && !(u.email_verified_at && !pending) && (
        <form action={requestEmailCode} className="card stack">
          <h3>{u.email_verified_at ? 'Сменить почту' : 'Подтвердить почту'}</h3>
          <label className="field">
            <span>Адрес почты</span>
            <input type="email" name="email" defaultValue={pending?.email ?? u.email ?? ''} required autoComplete="email" />
          </label>
          <Submit>{pending ? 'Отправить код ещё раз' : 'Отправить код'}</Submit>
          <p className="xs muted">Мы пришлём 6-значный код. Он действует 15 минут.</p>
        </form>
      )}

      {enabled && pending && (
        <form action={confirmEmailCode} className="card stack">
          <h3>Введите код</h3>
          <p className="small muted">Код отправлен на {pending.email}</p>
          <label className="field">
            <span>Код из письма</span>
            <input type="text" name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required placeholder="000000" />
          </label>
          <Submit>Подтвердить</Submit>
        </form>
      )}
    </div>
  );
}
