import { requireUser } from '@/lib/auth';
import { DELETE_WORD } from '@/lib/profile';
import { Flash, Title } from '@/components/ui';
import Submit from '@/components/Submit';
import { removeAccount, saveName, savePassword } from './actions';

export const dynamic = 'force-dynamic';

export default async function ProfilePage({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  const u = await requireUser();
  const hasPassword = Boolean(u.password_hash);

  return (
    <div className="stack">
      <Title>Профиль и безопасность</Title>
      <Flash error={searchParams.error} success={searchParams.ok} />

      <form action={saveName} className="card stack">
        <h3>Имя</h3>
        <label className="field"><span>Как к вам обращаться</span><input type="text" name="name" defaultValue={u.name} maxLength={100} required /></label>
        <Submit>Сохранить имя</Submit>
      </form>

      {hasPassword ? (
        <form action={savePassword} className="card stack">
          <h3>Сменить пароль</h3>
          <label className="field"><span>Текущий пароль</span><input type="password" name="current" autoComplete="current-password" required /></label>
          <label className="field"><span>Новый пароль (от 8 символов)</span><input type="password" name="next" autoComplete="new-password" minLength={8} required /></label>
          <Submit>Сменить пароль</Submit>
        </form>
      ) : (
        <div className="card small muted">Вы входите через Telegram, пароль не задан.</div>
      )}

      <form action={removeAccount} className="card stack">
        <h3 style={{ color: 'var(--bad)' }}>Удалить аккаунт</h3>
        <p className="small muted">
          Имя, почта, адреса и привязка Telegram будут стёрты, войти в этот аккаунт станет нельзя. История заказов и платежей сохранится для учёта.
          Удалить нельзя, пока на балансе есть деньги или есть активные заказы и отправления.
        </p>
        {hasPassword ? (
          <label className="field"><span>Пароль для подтверждения</span><input type="password" name="password" autoComplete="current-password" required /></label>
        ) : (
          <label className="field"><span>Для подтверждения введите слово {DELETE_WORD}</span><input type="text" name="confirm" required /></label>
        )}
        <Submit className="btn danger" confirm="Удалить аккаунт без возможности восстановления?" pendingText="…">Удалить аккаунт</Submit>
      </form>
    </div>
  );
}
