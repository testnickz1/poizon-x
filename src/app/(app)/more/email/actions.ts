'use server';

import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db';
import { requireUser, isEmail } from '@/lib/auth';
import { done, fail, str } from '@/lib/forms';
import { mailEnabled } from '@/lib/mail';
import { checkEmailCode, sendEmailCode } from '@/lib/emailVerify';
import { rateLimited, TOO_MANY } from '@/lib/rateLimit';

const BACK = '/more/email';

/** Шаг 1: отправить код на почту. Подходит и тем, кто зашёл через Telegram и почту ещё не указывал. */
export async function requestEmailCode(fd: FormData) {
  const u = await requireUser();
  if (!mailEnabled()) fail(BACK, 'Отправка писем пока не настроена. Напишите в поддержку');
  if (rateLimited(`emailcode:${u.id}`, 5, 10 * 60_000)) fail(BACK, TOO_MANY);
  const email = str(fd, 'email').toLowerCase().slice(0, 254);
  if (!isEmail(email)) fail(BACK, 'Некорректная почта');
  if (u.email_verified_at && u.email === email) done(BACK, 'Эта почта уже подтверждена');
  const { data: dup } = await db().from('users').select('id').eq('email', email).neq('id', u.id).maybeSingle();
  if (dup) fail(BACK, 'Эта почта уже привязана к другому аккаунту');
  if (!(await sendEmailCode(u.id, email))) fail(BACK, 'Не удалось отправить письмо. Попробуйте позже');
  revalidatePath(BACK);
  done(BACK, 'Код отправлен. Проверьте почту (и папку «Спам»)');
}

/** Шаг 2: ввести код. Адрес берём из отправленного кода, а не из формы. */
export async function confirmEmailCode(fd: FormData) {
  const u = await requireUser();
  if (rateLimited(`emailcheck:${u.id}`, 10, 10 * 60_000)) fail(BACK, TOO_MANY);
  const { data: row } = await db().from('email_codes').select('email').eq('user_id', u.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!row) fail(BACK, 'Сначала запросите код');
  const r = await checkEmailCode(u.id, row.email, str(fd, 'code'));
  if (!r.ok) fail(BACK, r.error);
  revalidatePath('/more');
  revalidatePath(BACK);
  done(BACK, 'Почта подтверждена');
}
