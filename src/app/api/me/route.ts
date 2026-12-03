import { db, User } from '@/lib/db';
import { authed, err, NEED_JSON, ok, readJson } from '@/lib/api';
import { changePassword, deleteAccount, publicProfile, updateName } from '@/lib/profile';
import { clearSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** GET /api/me: мой профиль (Read). */
export async function GET() {
  const a = await authed();
  if ('res' in a) return a.res;
  return ok({ user: publicProfile(a.user) });
}

/** PATCH /api/me: изменить имя и/или пароль (Update). Тело: { name?, currentPassword?, newPassword? }. Почта меняется через подтверждение кодом. */
export async function PATCH(req: Request) {
  const a = await authed();
  if ('res' in a) return a.res;
  const body = await readJson(req);
  if (!body) return err(NEED_JSON);
  if (body.name === undefined && body.newPassword === undefined) return err('Нечего менять: передайте name и/или newPassword');

  if (body.name !== undefined) {
    const r = await updateName(a.user.id, body.name);
    if (!r.ok) return err(r.error, r.status ?? 400);
  }
  if (body.newPassword !== undefined) {
    const r = await changePassword(a.user, String(body.currentPassword ?? ''), String(body.newPassword));
    if (!r.ok) return err(r.error, r.status ?? 400);
  }
  const { data } = await db().from('users').select('*').eq('id', a.user.id).single();
  return ok({ user: publicProfile(data as User) });
}

/** DELETE /api/me: удалить аккаунт (Delete). Тело: { password } (или { confirm: "УДАЛИТЬ" для входа через Telegram). */
export async function DELETE(req: Request) {
  const a = await authed();
  if ('res' in a) return a.res;
  const body = await readJson(req);
  if (!body) return err(NEED_JSON);
  const r = await deleteAccount(a.user, { password: String(body.password ?? ''), confirm: String(body.confirm ?? '') });
  if (!r.ok) return err(r.error, r.status ?? 400);
  clearSession();
  return ok({ deleted: true });
}
