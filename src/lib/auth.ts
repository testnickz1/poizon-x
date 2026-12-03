import bcrypt from 'bcryptjs';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { db, User } from './db';
import { sessionUserId } from './session';

export const hashPassword = (p: string) => bcrypt.hash(p, 10);
export const checkPassword = (p: string, hash: string) => bcrypt.compare(p, hash);

// cache(): в пределах одного запроса пользователь читается из БД один раз (layout + страница + действия)
export const getUser = cache(async (): Promise<User | null> => {
  const id = await sessionUserId();
  if (!id) return null;
  const { data } = await db().from('users').select('*').eq('id', id).maybeSingle();
  const u = (data as User) ?? null;
  return u && !u.deleted_at ? u : null; // удалённый аккаунт: сессия больше не действует
});

export async function requireUser(): Promise<User> {
  const u = await getUser();
  if (!u) redirect('/login');
  return u;
}

export async function requireStaff(): Promise<User> {
  const u = await requireUser();
  if (u.role !== 'manager' && u.role !== 'admin') redirect('/home');
  return u;
}

export async function requireAdmin(): Promise<User> {
  const u = await requireUser();
  if (u.role !== 'admin') redirect('/admin');
  return u;
}

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

/** Ищет пригласившего по ref: 100195, ref_100195 или PX-100195. */
export async function findReferrer(ref?: string | null): Promise<string | null> {
  if (!ref) return null;
  const digits = ref.replace(/\D/g, '');
  if (!digits) return null;
  const { data } = await db().from('users').select('id').eq('client_no', Number(digits)).maybeSingle();
  return data?.id ?? null;
}
