'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { done, fail, str } from '@/lib/forms';
import { clearSession } from '@/lib/session';
import { changePassword, deleteAccount, updateName } from '@/lib/profile';
import { rateLimited, TOO_MANY } from '@/lib/rateLimit';

const BACK = '/more/profile';

export async function saveName(fd: FormData) {
  const u = await requireUser();
  const r = await updateName(u.id, str(fd, 'name'));
  if (!r.ok) fail(BACK, r.error);
  revalidatePath('/', 'layout');
  done(BACK, 'Имя сохранено');
}

export async function savePassword(fd: FormData) {
  const u = await requireUser();
  if (rateLimited(`pwchange:${u.id}`, 5, 10 * 60_000)) fail(BACK, TOO_MANY);
  const r = await changePassword(u, String(fd.get('current') ?? '').slice(0, 200), String(fd.get('next') ?? '').slice(0, 200));
  if (!r.ok) fail(BACK, r.error);
  done(BACK, 'Пароль изменён');
}

export async function removeAccount(fd: FormData) {
  const u = await requireUser();
  if (rateLimited(`delacc:${u.id}`, 5, 10 * 60_000)) fail(BACK, TOO_MANY);
  const r = await deleteAccount(u, { password: String(fd.get('password') ?? '').slice(0, 200), confirm: str(fd, 'confirm') });
  if (!r.ok) fail(BACK, r.error);
  clearSession();
  redirect('/login');
}
