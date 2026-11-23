import { NextResponse } from 'next/server';
import { db, User } from '@/lib/db';
import { checkPassword } from '@/lib/auth';
import { createSession } from '@/lib/session';
import { verifyInitData } from '@/lib/telegram';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  if (!email || !password) return NextResponse.json({ ok: false, error: 'Введите почту и пароль' }, { status: 400 });

  const { data } = await db().from('users').select('*').eq('email', email).maybeSingle();
  const user = data as User | null;
  const valid = user?.password_hash ? await checkPassword(password, user.password_hash) : false;
  if (!user || !valid) return NextResponse.json({ ok: false, error: 'Неверная почта или пароль' }, { status: 401 });

  // Внутри Telegram: привязываем Telegram, если он свободен
  const init = verifyInitData(body.initData);
  if (init && !user.telegram_id) {
    const { data: taken } = await db().from('users').select('id').eq('telegram_id', init.user.id).maybeSingle();
    if (!taken) {
      await db().from('users').update({ telegram_id: init.user.id, telegram_username: init.user.username ?? null }).eq('id', user.id);
    }
  }
  await createSession(user.id);
  return NextResponse.json({ ok: true });
}