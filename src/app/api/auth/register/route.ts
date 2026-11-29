import { NextResponse } from 'next/server';
import { db, User } from '@/lib/db';
import { hashPassword, isEmail, findReferrer } from '@/lib/auth';
import { createSession } from '@/lib/session';
import { verifyInitData } from '@/lib/telegram';
import { notifyStaff } from '@/lib/notify';
import { clientCode } from '@/lib/config';

export const dynamic = 'force-dynamic';

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const name = String(body.name ?? '').trim();
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');

  if (!name) return bad('Введите имя');
  if (!isEmail(email)) return bad('Некорректная почта');
  if (password.length < 8) return bad('Пароль — не короче 8 символов');

  const { data: dup } = await db().from('users').select('id').eq('email', email).maybeSingle();
  if (dup) return bad('Эта почта уже зарегистрирована. Войдите.', 409);

  let tgId: number | null = null;
  let tgUsername: string | null = null;
  const init = verifyInitData(body.initData);
  if (init) {
    const { data: taken } = await db().from('users').select('id').eq('telegram_id', init.user.id).maybeSingle();
    if (taken) return bad('Этот Telegram уже привязан к аккаунту. Войдите через Telegram.', 409);
    tgId = init.user.id;
    tgUsername = init.user.username ?? null;
  }

  const referredBy = await findReferrer(body.ref || init?.startParam);
  const { data: created, error } = await db()
    .from('users')
    .insert({
      name,
      email,
      password_hash: await hashPassword(password),
      telegram_id: tgId,
      telegram_username: tgUsername,
      referred_by: referredBy,
    })
    .select('*')
    .single();
  if (error || !created) return bad('Не удалось создать аккаунт', 500);

  const u = created as User;
  await createSession(u.id);
  await notifyStaff(`👤 Новый клиент ${clientCode(u.client_no)} · ${u.name}`, `/admin/users/${u.id}`, 'Открыть клиента');
  return NextResponse.json({ ok: true });
}