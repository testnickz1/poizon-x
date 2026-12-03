import { NextResponse } from 'next/server';
import { db, User } from '@/lib/db';
import { checkPassword } from '@/lib/auth';
import { createSession } from '@/lib/session';
import { verifyInitData } from '@/lib/telegram';
import { clientIp, rateLimited, TOO_MANY } from '@/lib/rateLimit';
import { sendEmailCode } from '@/lib/emailVerify';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const email = String(body.email ?? '').trim().toLowerCase().slice(0, 254);
  const password = String(body.password ?? '').slice(0, 200);
  if (!email || !password) return NextResponse.json({ ok: false, error: 'Введите почту и пароль' }, { status: 400 });

  // Защита от перебора паролей: ограничиваем и по IP, и по почте
  if (rateLimited(`login:ip:${clientIp(req)}`, 30, 10 * 60_000) || rateLimited(`login:email:${email}`, 8, 10 * 60_000)) {
    return NextResponse.json({ ok: false, error: TOO_MANY }, { status: 429 });
  }

  const { data } = await db().from('users').select('*').eq('email', email).maybeSingle();
  const user = data as User | null;
  const valid = user?.password_hash ? await checkPassword(password, user.password_hash) : false;
  if (!user || !valid) return NextResponse.json({ ok: false, error: 'Неверная почта или пароль' }, { status: 401 });

  // Аккаунт, созданный по почте вне Telegram, входит только после подтверждения почты кодом из письма
  if (user.activation_required && !user.email_verified_at) {
    if (rateLimited(`loginmail:${user.id}`, 3, 10 * 60_000)) return NextResponse.json({ ok: false, error: TOO_MANY }, { status: 429 });
    const sent = await sendEmailCode(user.id, email);
    return NextResponse.json(
      { ok: false, verify: sent, email, error: sent ? 'Подтвердите почту: мы отправили код' : 'Не удалось отправить код. Попробуйте позже' },
      { status: 403 },
    );
  }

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